import type { Session } from "next-auth";

/** 로그인 상태를 잠시 확인하지 못했을 때 서버의 auth()가 던진다. 로그인이 끝난 것(null)과 구분한다. */
export class SessionCheckUnavailableError extends Error {
  constructor() {
    super("Sign-in state could not be checked");
    this.name = "SessionCheckUnavailableError";
  }
}

// 묶음이 달라 instanceof가 통하지 않는 곳(instrumentation)에서도 알아보도록 이름으로 본다.
export function isSessionCheckUnavailableError(error: unknown): boolean {
  return error instanceof Error && error.name === "SessionCheckUnavailableError";
}

/**
 * 확인하지 못한 요청의 session — 회원 정보 없이 표시만 싣는다.
 * NOTE: user: null을 명시해야 한다. 빼면 next-auth가 token을 user로 채운다.
 */
export function unavailableSession(expires: string): Session {
  const marked = { user: null, expires, checkUnavailable: true } as const;
  // 이 값은 auth()·middleware·session route가 걸러 내므로 Session을 쓰는 코드에 닿지 않는다.
  return marked as unknown as Session;
}

/** user가 없는 객체도 확인하지 못한 것으로 본다 — 어떤 경우에도 로그인된 값으로 읽히지 않게. */
export function isSessionCheckUnavailable(session: unknown): boolean {
  if (typeof session !== "object" || session === null) return false;
  if ("checkUnavailable" in session && session.checkUnavailable === true) return true;
  return !("user" in session) || !session.user;
}
