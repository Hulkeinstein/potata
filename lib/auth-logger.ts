import { AuthError } from "@auth/core/errors";
import type { NextAuthConfig } from "next-auth";
import { logServerError, logServerInfo } from "@/lib/server-log";

/**
 * Auth.js의 기본 logger는 오류 문장과 stack을 그대로 남긴다. 다른 서버 로그처럼 종류와 코드만 남긴다.
 */
export const authLogger: Required<NonNullable<NextAuthConfig["logger"]>> = {
  error(error) {
    if (!(error instanceof AuthError)) return logServerError("[auth] error:", error);
    // 운영 build는 class 이름을 줄여 name으로 종류를 알 수 없다 — 고정 문자열인 type을 함께 남긴다.
    logServerError("[auth] error:", error.cause?.err ?? error, { authType: error.type });
  },
  warn(code) {
    logServerInfo("[auth] warning:", { warning: code });
  },
  debug() {},
};
