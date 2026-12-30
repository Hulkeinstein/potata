import { parseSafeReturnTo } from "./onboarding";

const AUTH_PATH = /^\/(?:login|signup|verify-email|onboarding|forgot-password)(?:[/?#]|$)/;

export function buildLoginUrl(pathname: string, search: string): string {
  // 인증 화면의 이메일이나 로그인 주소 자체가 복귀 주소에 섞이지 않게 한다.
  const query = search.replace(/^\?/, "");
  const target = AUTH_PATH.test(pathname)
    ? new URLSearchParams(query).get("callbackUrl")
    : pathname + (query ? `?${query}` : "");
  const returnTo = parseSafeReturnTo(target);
  if (returnTo === "/" || AUTH_PATH.test(returnTo)) return "/login";
  return `/login?callbackUrl=${encodeURIComponent(returnTo)}`;
}
