import { NextResponse } from "next/server";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { isValidEmail, normalizeEmail } from "@/lib/normalize";
import { runAfterResponse, sendResetLink } from "@/lib/password-reset";
import { passwordResetErrorResponse, readPasswordResetRequest } from "@/lib/password-reset-api";
import { consumeResetEmailLimit } from "@/lib/password-reset-limit";
import { requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

const MAX_EMAIL_LENGTH = 254;

/** 재설정 메일 요청. 가입된 이메일인지와 관계없이 같은 응답을 준다. */
export async function POST(req: Request) {
  try {
    const parsed = await readPasswordResetRequest(req, "password-reset-ip");
    if (!parsed.ok) return parsed.response;
    if (typeof parsed.body.email !== "string") return requestBodyErrorResponse("invalid");
    const email = normalizeEmail(parsed.body.email);
    if (email.length > MAX_EMAIL_LENGTH || !isValidEmail(email)) return passwordResetErrorResponse("INVALID_EMAIL");
    if (!(await consumeResetEmailLimit(email))) return passwordResetErrorResponse("RESET_LIMIT");
    // 회원 조회와 발송은 응답을 보낸 뒤에 한다.
    runAfterResponse(() => sendResetLink(email));
    return NextResponse.json({ success: true });
  } catch (error) {
    logServerError("[password-reset/request] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
