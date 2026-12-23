export const ONBOARDING_REQUIRED_CODE = "ONBOARDING_REQUIRED";

type OnboardingMessages = { readonly profileRequired: string; readonly profilePreparing: string };

/** alert·confirm은 화면을 멈춘다. 되돌린 상태가 먼저 그려지도록 다음 그리기까지 기다린다. */
export function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

/**
 * 프로필 설정이 필요하다는 응답이면 안내하고 true를 돌려준다. 화면은 다른 오류 분기보다 먼저 부른다.
 * 지금 마칠 수 없는 회원(canComplete가 true가 아님)은 저장되지 않는 화면으로 보내지 않는다.
 */
export function handleOnboardingRequired(
  payload: unknown,
  messages: OnboardingMessages,
  navigate: (url: string) => void = (url) => window.location.assign(url),
): boolean {
  if (typeof payload !== "object" || payload === null) return false;
  if (!("code" in payload) || payload.code !== ONBOARDING_REQUIRED_CODE) return false;
  if (!("canComplete" in payload) || payload.canComplete !== true) {
    alert(messages.profilePreparing);
    return true;
  }
  if (confirm(messages.profileRequired)) {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    navigate(`/onboarding/profile?returnTo=${encodeURIComponent(returnTo)}`);
  }
  return true;
}
