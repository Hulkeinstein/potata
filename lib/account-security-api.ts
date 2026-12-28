import "server-only";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import type { AccountRequest, AccountSecurityError, Confirmation } from "@/lib/account-security";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-constants";
import { isJsonRequest, readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { readSignInId } from "@/lib/sign-in-id";

// 틀린 비밀번호에 401을 쓰지 않는다 — 화면이 로그인이 끝난 것으로 읽는다.
const ERRORS: Record<AccountSecurityError, { readonly status: number; readonly error: string }> = {
  NOT_SIGNED_IN: { status: 401, error: "로그인이 필요합니다." },
  PASSWORD_SHORT: { status: 400, error: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.` },
  PASSWORD_LONG: { status: 400, error: "비밀번호가 너무 깁니다. 더 짧게 입력해주세요." },
  PASSWORD_SAME: { status: 400, error: "지금과 다른 비밀번호를 입력해 주세요." },
  WRONG_PASSWORD: { status: 403, error: "현재 비밀번호가 올바르지 않습니다." },
  GOOGLE_CONFIRM_REQUIRED: { status: 403, error: "Google로 다시 확인해 주세요." },
  CONFIRM_LIMIT: { status: 429, error: "비밀번호 확인 횟수를 넘었습니다. 다시 로그인한 뒤 시도해 주세요." },
  ACCOUNT_CHANGED: { status: 409, error: "계정 정보가 방금 바뀌었습니다. 다시 로그인해 주세요." },
};

export function accountSecurityErrorResponse(code: AccountSecurityError): NextResponse {
  const { status, error } = ERRORS[code];
  return NextResponse.json({ success: false, code, error }, { status });
}

function readConfirmation({ method, currentPassword }: Record<string, unknown>): Confirmation | null {
  if (method === "google") return { method };
  return method === "password" && typeof currentPassword === "string" ? { method, currentPassword } : null;
}

type ParsedRequest =
  | { readonly ok: true; readonly value: { readonly account: AccountRequest; readonly body: Record<string, unknown> } }
  | { readonly ok: false; readonly response: NextResponse };

/**
 * 두 POST가 함께 쓰는 확인: JSON 요청 → 본문 → 로그인 → 이 로그인의 식별자.
 * 로그인은 본문을 다 받은 뒤, 저장에 가장 가까운 때에 확인한다.
 */
export async function readAccountRequest(req: Request): Promise<ParsedRequest> {
  if (!isJsonRequest(req)) return { ok: false, response: requestBodyErrorResponse("invalid") };
  const parsed = await readJsonBody<unknown>(req);
  if (!parsed.ok) return { ok: false, response: requestBodyErrorResponse(parsed.error) };
  const isObject = typeof parsed.value === "object" && parsed.value !== null && !Array.isArray(parsed.value);
  const body = isObject ? (parsed.value as Record<string, unknown>) : {};
  const confirmation = readConfirmation(body);
  const { email: shownEmail } = body;
  if (!confirmation || typeof shownEmail !== "string") return { ok: false, response: requestBodyErrorResponse("invalid") };
  const session = await auth();
  if (!session?.user?.id) return { ok: false, response: accountSecurityErrorResponse("NOT_SIGNED_IN") };
  const signInId = await readSignInId(req.headers, session.user.id);
  if (!signInId) return { ok: false, response: accountSecurityErrorResponse("NOT_SIGNED_IN") };
  return { ok: true, value: { account: { userId: session.user.id, shownEmail, signInId, googleAuthTime: session.googleAuthTime, confirmation }, body } };
}
