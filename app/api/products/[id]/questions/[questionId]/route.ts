import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { isAdmin } from "@/lib/admin";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { limitActivity } from "@/lib/activity-limit";
import { logServerError } from "@/lib/server-log";

const missing = () => NextResponse.json({ success: false, error: "질문을 찾을 수 없습니다." }, { status: 404 });

// PATCH: 질문 수정 — 본인만(admin도 타인 질문 수정 불가)
// 보안 게이트: auth → params → body 파싱 → content 검증 → 조회(404) → 소유검증(403) → update → revalidate → 200
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string }> },
) {
  try {
    // 1. 인증 게이트 — session.user.id만 신뢰 (body userId 불신)
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const editLimit = await limitActivity("edit", session.user.id);
    if (editLimit) return editLimit;

    // 2. URL params 분해 — body productId/questionId 불신
    const { id: productId, questionId } = await params;

    // 3. body JSON 파싱 — 실패 시 400
    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json(
        { success: false, error: "Invalid request body" },
        { status: 400 },
      );
    }
    const body = parsedBody.value;

    // 4. content 검증 — string·trim·≤2000
    const content =
      body !== null && typeof body === "object" && "content" in body
        ? (body as Record<string, unknown>).content
        : undefined;

    if (typeof content !== "string" || content.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "content는 비어있을 수 없습니다." },
        { status: 400 },
      );
    }
    if (content.trim().length > 2000) {
      return NextResponse.json(
        { success: false, error: "content는 2000자 이하여야 합니다." },
        { status: 400 },
      );
    }

    const updated = await writeAsMember({ self: session.user.id }, async (tx) => {
      const existing = await tx.question.findUnique({
        where: { id: questionId },
        select: { userId: true, productId: true },
      });
      if (!existing || existing.productId !== productId) return missing();
      if (existing.userId !== session.user.id) {
        return NextResponse.json({ success: false, error: "본인 질문만 수정할 수 있습니다." }, { status: 403 });
      }
      return tx.question.update({
        where: { id: questionId },
        data: { content: content.trim() },
      });
    });
    if (updated instanceof NextResponse) return updated;

    // 8. 캐시 무효화 — 상품 상세 페이지
    revalidatePath(`/product/${productId}`);

    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[questions PATCH] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 },
    );
  }
}

const forbidden = () => NextResponse.json({ success: false, error: "삭제 권한이 없습니다." }, { status: 403 });

// DELETE: 질문 삭제 — 본인 또는 admin(답변 onDelete:Cascade 자동 삭제)
// 보안 게이트: auth → params → 조회(404) → 소유 OR admin(아니면 403) → delete → revalidate → 200
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string }> },
) {
  try {
    // 1. 인증 게이트 — session.user.id만 신뢰
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // 2. URL params 분해
    const { id: productId, questionId } = await params;

    const query = {
      where: { id: questionId },
      select: { userId: true, productId: true },
    } as const;
    const existing = await prisma.question.findUnique(query);
    if (!existing || existing.productId !== productId) return missing();
    if (existing.userId !== session.user.id && !isAdmin(session.user.email)) return forbidden();
    const blocked = await writeAsMember({
      self: session.user.id,
      others: [existing.userId],
    }, async (tx) => {
      const current = await tx.question.findUnique(query);
      if (!current || current.productId !== productId || current.userId !== existing.userId) return missing();
      if (current.userId !== session.user.id && !isAdmin(session.user.email)) return forbidden();
      await tx.question.delete({ where: { id: questionId } });
      return null;
    });
    if (blocked) return blocked;

    // 6. 캐시 무효화 — 상품 상세 페이지
    revalidatePath(`/product/${productId}`);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[questions DELETE] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 },
    );
  }
}
