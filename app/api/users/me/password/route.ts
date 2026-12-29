import { NextResponse } from "next/server";
import { changePassword } from "@/lib/account-security";
import { accountSecurityErrorResponse, readAccountRequest } from "@/lib/account-security-api";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { notifyPasswordChanged } from "@/lib/password-reset";
import { requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

/** 비밀번호 변경. 프로필을 마치지 않은 회원도 자기 계정을 지킬 수 있어야 하므로 완료 여부를 보지 않는다. */
export async function POST(req: Request) {
  try {
    const parsed = await readAccountRequest(req);
    if (!parsed.ok) return parsed.response;
    const { account, body } = parsed.value;
    if (typeof body.newPassword !== "string") return requestBodyErrorResponse("invalid");
    const result = await changePassword({ ...account, newPassword: body.newPassword });
    if (!result.ok) return accountSecurityErrorResponse(result.error);
    notifyPasswordChanged(account.userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    logServerError("[me/password] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
