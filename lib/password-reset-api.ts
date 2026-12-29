import "server-only";
import { NextResponse } from "next/server";
import { isPasswordResetOpen } from "@/lib/password-reset";
import { clientIp, consumeSharedRateLimit } from "@/lib/rate-limit";
import { isJsonRequest, readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";

const IP_LIMIT = 20;
const IP_WINDOW_MS = 10 * 60 * 1000;

const ERRORS = {
  RESET_UNAVAILABLE: { status: 503, error: "이메일로 재설정하는 기능은 준비 중입니다." },
  RESET_LIMIT: { status: 429, error: "요청이 너무 잦습니다. 잠시 후 다시 시도해주세요." },
  RESET_LINK_INVALID: { status: 400, error: "링크가 만료됐거나 이미 쓰였습니다." },
  INVALID_EMAIL: { status: 400, error: "올바른 이메일 형식을 입력해주세요." },
} as const;

export function passwordResetErrorResponse(code: keyof typeof ERRORS): NextResponse {
  const { status, error } = ERRORS[code];
  return NextResponse.json({ success: false, code, error }, { status });
}

type ParsedRequest = { readonly ok: true; readonly body: Record<string, unknown> } | { readonly ok: false; readonly response: NextResponse };

/** 두 POST가 함께 쓰는 확인: JSON 요청 → 열려 있는가 → 발신지 한도 → 본문. 로그인은 보지 않는다. */
export async function readPasswordResetRequest(req: Request, limitKey: "password-reset-ip" | "password-reset-confirm-ip"): Promise<ParsedRequest> {
  if (!isJsonRequest(req)) return { ok: false, response: requestBodyErrorResponse("invalid") };
  if (!isPasswordResetOpen()) return { ok: false, response: passwordResetErrorResponse("RESET_UNAVAILABLE") };
  if (!(await consumeSharedRateLimit(`${limitKey}:${clientIp(req)}`, IP_LIMIT, IP_WINDOW_MS)).allowed) return { ok: false, response: passwordResetErrorResponse("RESET_LIMIT") };
  const parsed = await readJsonBody<unknown>(req);
  if (!parsed.ok) return { ok: false, response: requestBodyErrorResponse(parsed.error) };
  const isObject = typeof parsed.value === "object" && parsed.value !== null && !Array.isArray(parsed.value);
  return { ok: true, body: isObject ? (parsed.value as Record<string, unknown>) : {} };
}
