import type { Instrumentation } from "next";
import { logServerError } from "@/lib/server-log";
import { isSessionCheckUnavailableError } from "@/lib/session-check";

// route가 스스로 잡지 못한 서버 오류를 한곳에서 기록한다(Next 16 onRequestError).
// NOTE: request.headers·query·error.message는 남기지 않는다 — 쿠키·토큰·입력값이 들어갈 수 있다.
// Node·Edge 두 runtime에서 호출되므로 Node 전용 API를 쓰지 않는다.
// NOTE: 이 훅은 추가 기록일 뿐이다. route가 잡지 못한 오류는 Next.js 기본 로그가 message·stack을 따로 찍으며,
// 그것까지 막지는 못한다(route 안에서 잡아 logServerError로 남기는 것이 1차 방어).
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  // 로그인 상태를 확인하지 못한 요청은 확인 지점에서 원인(종류·코드)을 이미 남겼다. 같은 실패를 다시 적지 않는다.
  if (isSessionCheckUnavailableError(error)) return;
  const digest = typeof error === "object" && error !== null ? (error as { digest?: unknown }).digest : undefined;
  logServerError("[request error]", error, {
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    ...(context.renderSource ? { renderSource: context.renderSource } : {}),
    ...(typeof digest === "string" ? { digest } : {}),
  });
};
