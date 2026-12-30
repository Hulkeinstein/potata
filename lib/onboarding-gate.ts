import "server-only";
import { NextResponse } from "next/server";
import { ACCOUNT_WITHDRAWAL_SOURCE } from "@/lib/member-write";
import { ONBOARDING_REQUIRED_CODE } from "@/lib/onboarding-required";
import { canCompleteOnboarding } from "@/lib/prelaunch-access";
import { prisma } from "@/lib/prisma";

export type ProfileStatus =
  | { readonly kind: "complete" }
  | { readonly kind: "incomplete"; readonly canComplete: boolean }
  | { readonly kind: "missing" };

/**
 * 프로필 설정(약관 동의 포함)을 마쳤는지 DB에서 읽는다. 로그인 token에는 완료 여부가 없다.
 * 완료 기준은 이 함수 한 곳에만 둔다. DB 오류는 잡지 않는다 — 부른 route가 500으로 막는다.
 */
export async function getProfileStatus(userId: string): Promise<ProfileStatus> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { onboardingCompletedAt: true, email: true, emailVerified: true },
  });
  if (!user) return { kind: "missing" };
  if (user.onboardingCompletedAt) return { kind: "complete" };
  // 탈퇴한 회원도 프로필이 비워진 채로 남는다.
  const withdrawal = await prisma.userConsent.findFirst({
    where: { userId, source: ACCOUNT_WITHDRAWAL_SOURCE },
    select: { id: true },
  });
  if (withdrawal) return { kind: "missing" };
  return { kind: "incomplete", canComplete: canCompleteOnboarding(user) };
}

/** 완료한 회원이면 null, 아니면 route가 그대로 돌려줄 응답 */
export function profileStatusResponse(status: ProfileStatus): NextResponse | null {
  if (status.kind === "complete") return null;
  if (status.kind === "missing") {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(
    {
      success: false,
      code: ONBOARDING_REQUIRED_CODE,
      canComplete: status.canComplete,
      error: "프로필 설정을 마친 회원만 이용할 수 있습니다.",
    },
    { status: 403 },
  );
}

/** 프로필 설정을 마친 회원만 진행한다. 본문 읽기·한도 소비·외부 호출보다 먼저 부른다. */
export async function requireCompletedProfile(userId: string): Promise<NextResponse | null> {
  return profileStatusResponse(await getProfileStatus(userId));
}
