import { isLegalSignupReady } from "@/lib/onboarding";

type ExistingAccount = {
  readonly email: string;
  readonly emailVerified: boolean;
};

export function isPrelaunchOnboardingUser(user: ExistingAccount | null): boolean {
  const configuredEmail = process.env.PRELAUNCH_ONBOARDING_EMAIL?.trim().toLowerCase();
  return Boolean(
    configuredEmail && /^[^\s,@]+@[^\s,@]+\.[^\s,@]+$/.test(configuredEmail) &&
    user?.emailVerified && user.email.toLowerCase() === configuredEmail
  );
}

/** 지금 프로필 설정을 저장할 수 있는 계정인지 — onboarding 저장과 완료 확인이 같은 기준을 쓴다. */
export function canCompleteOnboarding(user: ExistingAccount): boolean {
  return isLegalSignupReady() || isPrelaunchOnboardingUser(user);
}
