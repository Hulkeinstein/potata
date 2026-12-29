import "server-only";
import { getToken } from "next-auth/jwt";

/**
 * 이 로그인의 식별자를 요청 cookie에서 읽는다. 로그인 단위로 횟수를 셀 때만 쓴다.
 * 브라우저에 보이지 않도록 session에는 싣지 않는다.
 * NOTE: 로그인 여부는 판정하지 않는다 — 부르는 쪽이 auth()를 먼저 통과시키고 그 회원의 id를 넘긴다.
 */
export async function readSignInId(headers: Headers, userId: string): Promise<string | null> {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  // cookie만 넘긴다 — getToken은 cookie가 없으면 Authorization header도 읽는다.
  const req = { headers: new Headers({ cookie: headers.get("cookie") ?? "" }) };
  for (const secureCookie of [true, false]) {
    const token = await getToken({ req, secret, secureCookie });
    if (token?.id === userId && typeof token.signInId === "string" && token.signInId) return token.signInId;
  }
  return null;
}
