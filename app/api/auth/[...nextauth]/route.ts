import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { isSessionCheckUnavailable } from "@/lib/session-check";

type Handler = (request: NextRequest) => Promise<Response>;

/**
 * session 조회·갱신에서 로그인 상태를 확인하지 못했으면 503으로 바꾼다. 조회의 본문은 null, 갱신의 본문은 빈 객체다 —
 * 갱신(update)은 본문이 null이면 next-auth client가 예외로 끝나 화면이 loading에 머문다. 조회는 반대로 null이어야
 * 로그인이 끝난 것과 구분된다.
 * 표시만 담긴 객체를 그대로 주면 화면이 로그인된 것으로 본다. cookie header는 받은 그대로 전달한다.
 * 다른 auth 경로의 응답은 손대지 않는다.
 */
function withSessionCheck(handler: Handler): Handler {
  return async (request) => {
    const response = await handler(request);
    if (!request.nextUrl.pathname.endsWith("/session") || !response.ok) return response;
    // 읽을 수 없는 본문이면 손대지 않고 그대로 돌려준다.
    const body: unknown = await response.clone().json().catch(() => null);
    if (!isSessionCheckUnavailable(body)) return response;
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(request.method === "POST" ? "{}" : "null", { status: 503, headers });
  };
}

export const GET = withSessionCheck(handlers.GET);
export const POST = withSessionCheck(handlers.POST);
