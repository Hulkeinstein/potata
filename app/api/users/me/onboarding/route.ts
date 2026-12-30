import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { LEGAL_VERSION, legalDocumentUpsert, parseOnboardingInput } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { canCompleteOnboarding } from "@/lib/prelaunch-access";
import { toUserSettingsData } from "@/lib/user-settings";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { name: true, avatar: true, handle: true, onboardingCompletedAt: true, settings: { select: { preferredSize: true, aiCoordinatorEnabled: true, heightCm: true, weightKg: true } } },
  });
  if (!user) return NextResponse.json({ success: false, error: "계정을 찾을 수 없습니다." }, { status: 404 });
  return NextResponse.json({ success: true, data: { ...user, settings: toUserSettingsData(user.settings), legalVersion: LEGAL_VERSION } });
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const parsedBody = await readJsonBody<unknown>(request);
  if (!parsedBody.ok) {
    if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
    return NextResponse.json({ success: false, error: "JSON 형식이 올바르지 않습니다." }, { status: 400 });
  }
  const body = parsedBody.value;
  const parsed = parseOnboardingInput(body);
  if (!parsed.ok) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });

  try {
    const result = await writeAsMember({ self: session.user.id }, async (tx) => {
      const current = await tx.user.findUnique({ where: { id: session.user.id }, select: { handle: true, onboardingCompletedAt: true, email: true, emailVerified: true } });
      if (!current) throw new Error("ACCOUNT_NOT_FOUND");
      if (current.onboardingCompletedAt) return { handle: current.handle, completed: true };
      if (!canCompleteOnboarding(current)) throw new Error("SIGNUP_NOT_READY");
      if (current.handle && current.handle !== parsed.value.handle) throw new Error("HANDLE_LOCKED");

      const types = ["TERMS", "PRIVACY", "MARKETING"] as const;
      const documents = await Promise.all(types.map((type) => tx.legalDocumentVersion.upsert(legalDocumentUpsert(type))));
      const completedAt = new Date();
      const user = await tx.user.update({
        where: { id: session.user.id },
        data: { name: parsed.value.name, handle: parsed.value.handle, onboardingCompletedAt: completedAt },
        select: { handle: true },
      });
      await tx.userSettings.upsert({ where: { userId: session.user.id }, create: { userId: session.user.id, ...parsed.value.settings }, update: parsed.value.settings });
      await tx.userConsent.createMany({ data: documents.map((document) => ({ userId: session.user.id, documentVersionId: document.id, action: document.type === "MARKETING" && !parsed.value.marketingAccepted ? "WITHDRAW" : "GRANT", source: "ONBOARDING_PROFILE" })) });
      return { handle: user.handle, completed: true };
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    const refusal = memberWriteErrorResponse(error);
    if (refusal) return refusal;
    if (error instanceof Error && error.message === "SIGNUP_NOT_READY") return NextResponse.json({ success: false, error: "공개 가입 준비 중입니다." }, { status: 403 });
    if (error instanceof Error && error.message === "ACCOUNT_NOT_FOUND") return NextResponse.json({ success: false, error: "계정을 찾을 수 없습니다." }, { status: 404 });
    if (error instanceof Error && error.message === "HANDLE_LOCKED") return NextResponse.json({ success: false, error: "이미 설정한 핸들은 변경할 수 없습니다." }, { status: 409 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ success: false, error: "이미 사용 중인 핸들입니다." }, { status: 409 });
    logServerError("[me/onboarding PATCH] error:", error);
    return NextResponse.json({ success: false, error: "프로필을 저장하지 못했습니다." }, { status: 500 });
  }
}
