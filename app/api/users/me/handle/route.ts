import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { validateHandle } from "@/lib/handle";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { profileStatusResponse, requireCompletedProfile } from "@/lib/onboarding-gate";
import { canCompleteOnboarding } from "@/lib/prelaunch-access";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { logServerError } from "@/lib/server-log";

/**
 * PATCH /api/users/me/handle
 *
 * 본인 handle 설정 (null→set). actor=session.user.id 고정 — body userId 무시(IDOR 차단).
 * Zero Trust: client validateHandle 결과 신뢰 금지 → 서버 재검증.
 * unique 선행 체크 + P2002 catch: 경쟁 조건 최종 방어.
 */
export async function PATCH(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    // actor는 반드시 session에서만 — body의 userId를 절대 읽지 않음(IDOR 방어)
    const actorId = session.user.id;
    const profileBlock = await requireCompletedProfile(actorId);
    if (profileBlock) return profileBlock;

    const parsedBody = await readJsonBody<{ handle?: unknown }>(req);
    if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
    const body = parsedBody.value;

    // 서버 재검증 — 클라이언트 입력 신뢰 금지(Zero Trust)
    const validation = validateHandle(String(body.handle ?? ""));
    if (!validation.ok) {
      return NextResponse.json(
        { success: false, error: `핸들: ${validation.error}` },
        { status: 400 }
      );
    }
    const handle = validation.value;

    return await writeAsMember({ self: actorId }, async (tx) => {
      const me = await tx.user.findUnique({
        where: { id: actorId },
        select: { handle: true, onboardingCompletedAt: true, email: true, emailVerified: true },
      });
      const block = profileStatusResponse(!me ? { kind: "missing" } : me.onboardingCompletedAt
        ? { kind: "complete" } : { kind: "incomplete", canComplete: canCompleteOnboarding(me) });
      if (block) return block;
      if (me?.handle) {
        return NextResponse.json(
          { success: false, error: "핸들은 이미 설정되어 변경할 수 없습니다." },
          { status: 409 }
        );
      }

      const existingHandle = await tx.user.findUnique({
        where: { handle },
        select: { id: true },
      });
      if (existingHandle) {
        return NextResponse.json(
          { success: false, error: "이미 사용 중인 핸들입니다." },
          { status: 409 }
        );
      }

      await tx.user.update({
        where: { id: actorId },
        data: { handle },
      });
      return NextResponse.json({ success: true, data: { handle } });
    });
  } catch (error) {
    const refusal = memberWriteErrorResponse(error);
    if (refusal) return refusal;
    // Prisma unique 제약 위반(P2002) — 동시 요청 경쟁 최종 방어
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return NextResponse.json(
        { success: false, error: "이미 사용 중인 핸들입니다." },
        { status: 409 }
      );
    }
    logServerError("[me/handle PATCH] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}

/**
 * GET /api/users/me/handle
 *
 * 본인 handle 조회. JWT에 handle이 없으므로 DB에서 직접 읽음.
 * 배너가 handle null 판정에 사용.
 */
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { handle: true },
    });

    return NextResponse.json({ success: true, data: { handle: user?.handle ?? null } });
  } catch (error) {
    logServerError("[me/handle GET] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}
