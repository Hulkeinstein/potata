import "server-only";
import { getToken } from "next-auth/jwt";

/**
 * 로그인 식별자와 표식은 브라우저에 보이지 않도록 session에는 싣지 않는다.
 * NOTE: 로그인 여부는 판정하지 않는다 — 부르는 쪽이 auth()를 먼저 통과시키고 그 회원의 id를 넘긴다.
 */
async function readSignInToken(headers: Headers, userId: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  // cookie만 넘긴다 — getToken은 cookie가 없으면 Authorization header도 읽는다.
  const req = { headers: new Headers({ cookie: headers.get("cookie") ?? "" }) };
  for (const secureCookie of [true, false]) {
    const token = await getToken({ req, secret, secureCookie });
    if (token?.id === userId && typeof token.signInId === "string" && token.signInId) {
      return { signInId: token.signInId, sessionStamp: token.sessionStamp };
    }
  }
  return null;
}

export async function readSignInId(headers: Headers, userId: string): Promise<string | null> {
  return (await readSignInToken(headers, userId))?.signInId ?? null;
}

/** 요청 본문의 값은 위조할 수 있으므로 두 값 모두 같은 로그인 cookie에서만 읽는다. */
export async function readSignInWithStamp(headers: Headers, userId: string) {
  const token = await readSignInToken(headers, userId);
  if (!token || typeof token.sessionStamp !== "string" || !token.sessionStamp) return null;
  return { signInId: token.signInId, sessionStamp: token.sessionStamp };
}
