import { NextResponse } from "next/server";
import { accountSecurityErrorResponse } from "@/lib/account-security-api";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { notifyPasswordChanged, resetPassword } from "@/lib/password-reset";
import { passwordResetErrorResponse, readPasswordResetRequest } from "@/lib/password-reset-api";
import { requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

/** 메일의 링크로 새 비밀번호를 저장한다. 로그인은 대신하지 않는다. */
export async function POST(req: Request) {
  try {
    const parsed = await readPasswordResetRequest(req, "password-reset-confirm-ip");
    if (!parsed.ok) return parsed.response;
    const { token, newPassword } = parsed.body;
    if (typeof token !== "string" || typeof newPassword !== "string") return requestBodyErrorResponse("invalid");
    const result = await resetPassword(token, newPassword);
    if (!result.ok) return result.error === "RESET_LINK_INVALID" ? passwordResetErrorResponse(result.error) : accountSecurityErrorResponse(result.error);
    notifyPasswordChanged(result.value.userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    logServerError("[password-reset/confirm] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
