import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getAccountSecurity } from "@/lib/account-security";
import { accountSecurityErrorResponse } from "@/lib/account-security-api";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { logServerError } from "@/lib/server-log";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) return accountSecurityErrorResponse("NOT_SIGNED_IN");
    const result = await getAccountSecurity(session.user.id, session.googleAuthTime);
    return result.ok ? NextResponse.json({ success: true, data: result.value }) : accountSecurityErrorResponse(result.error);
  } catch (error) {
    logServerError("[me/security] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
