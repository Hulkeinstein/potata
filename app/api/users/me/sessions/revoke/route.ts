import { NextResponse } from "next/server";
import { revokeSessions } from "@/lib/account-security";
import { accountSecurityErrorResponse, readAccountRequest } from "@/lib/account-security-api";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { memberWriteErrorResponse } from "@/lib/member-write";
import { logServerError } from "@/lib/server-log";

/** 모든 기기에서 로그아웃. 프로필 완료 여부를 보지 않는다. */
export async function POST(req: Request) {
  try {
    const parsed = await readAccountRequest(req);
    if (!parsed.ok) return parsed.response;
    const result = await revokeSessions(parsed.value.account);
    return result.ok ? NextResponse.json({ success: true }) : accountSecurityErrorResponse(result.error);
  } catch (error) {
    const refusal = memberWriteErrorResponse(error);
    if (refusal) return refusal;
    logServerError("[me/sessions/revoke] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
