import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { parseUserSettingsPatch, toUserSettingsData } from "@/lib/user-settings";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { profileStatusResponse, requireCompletedProfile } from "@/lib/onboarding-gate";
import { canCompleteOnboarding } from "@/lib/prelaunch-access";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { logServerError } from "@/lib/server-log";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    const settings = await prisma.userSettings.findUnique({
      where: { userId: session.user.id },
      select: { preferredSize: true, aiCoordinatorEnabled: true, heightCm: true, weightKg: true },
    });
    return NextResponse.json({ success: true, data: toUserSettingsData(settings) });
  } catch (error) {
    logServerError("[me/settings GET] error:", error);
    return NextResponse.json({ success: false, error: "설정을 불러오지 못했습니다." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    const userId = session.user.id;
    const profileBlock = await requireCompletedProfile(userId);
    if (profileBlock) return profileBlock;
    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json({ success: false, error: "JSON 형식이 올바르지 않습니다." }, { status: 400 });
    }
    const body = parsedBody.value;
    const parsed = parseUserSettingsPatch(body);
    if (!parsed.ok) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    return await writeAsMember({ self: userId }, async (tx) => {
      const me = await tx.user.findUnique({
        where: { id: userId },
        select: { onboardingCompletedAt: true, email: true, emailVerified: true },
      });
      const block = profileStatusResponse(!me ? { kind: "missing" } : me.onboardingCompletedAt
        ? { kind: "complete" } : { kind: "incomplete", canComplete: canCompleteOnboarding(me) });
      if (block) return block;
      const settings = await tx.userSettings.upsert({
        where: { userId },
        create: { userId, ...parsed.value },
        update: parsed.value,
        select: { preferredSize: true, aiCoordinatorEnabled: true, heightCm: true, weightKg: true },
      });
      return NextResponse.json({ success: true, data: settings });
    });
  } catch (error) {
    const refusal = memberWriteErrorResponse(error);
    if (refusal) return refusal;
    logServerError("[me/settings PATCH] error:", error);
    return NextResponse.json({ success: false, error: "설정을 저장하지 못했습니다." }, { status: 500 });
  }
}
