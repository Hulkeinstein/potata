import type { Instrumentation } from "next";
import { logServerError } from "@/lib/server-log";

// route가 스스로 잡지 못한 서버 오류를 한곳에서 기록한다(Next 16 onRequestError).
// NOTE: request.headers·query·error.message는 남기지 않는다 — 쿠키·토큰·입력값이 들어갈 수 있다.
// Node·Edge 두 runtime에서 호출되므로 Node 전용 API를 쓰지 않는다.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const digest = typeof error === "object" && error !== null ? (error as { digest?: unknown }).digest : undefined;
  logServerError("[request error]", error, {
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    ...(context.renderSource ? { renderSource: context.renderSource } : {}),
    ...(typeof digest === "string" ? { digest } : {}),
  });
};
