import "server-only";
import type { Prisma } from "@prisma/client";
import { confirmMember, findMember, type AccountRequest, type AccountSecurityError } from "@/lib/account-security";
import { isAdmin } from "@/lib/admin";
import { isFreshGoogleAuth } from "@/lib/benefits/google-reauth";
import { isSameSessionStamp, sessionStamp } from "@/lib/session-stamp";

const GOOGLE_MAX_AGE_MS = 10 * 60 * 1000;
type WithdrawalConfirmationError = AccountSecurityError | "ADMIN_ACCOUNT";
export type WithdrawalRequest = AccountRequest & { readonly sessionStamp: string };

/** 잠금 대기 중 변경을 감지하기 위한 서버 내부 값으로, 응답이나 로그에 담지 않는다. */
export interface ConfirmedMember {
  readonly userId: string;
  readonly email: string;
  readonly passwordHash: string | null;
  readonly method: AccountRequest["confirmation"]["method"];
  readonly googleAuthTime: number | undefined;
}

export async function confirmWithdrawal(request: WithdrawalRequest): Promise<
  { ok: true; value: ConfirmedMember } | { ok: false; error: WithdrawalConfirmationError }
> {
  const member = await findMember(request.userId);
  // auth() 뒤 다른 기기에서 로그인이 끝났으면 본인 확인 횟수도 차감하지 않는다.
  if (!member || !isSameSessionStamp(request.sessionStamp, sessionStamp(request.userId, member.passwordHash))) {
    return { ok: false, error: "NOT_SIGNED_IN" };
  }
  if (member.email !== request.shownEmail) return { ok: false, error: "ACCOUNT_CHANGED" };
  if (isAdmin(member.email)) return { ok: false, error: "ADMIN_ACCOUNT" };

  const error = await confirmMember(member, request, { googleMaxAgeMs: GOOGLE_MAX_AGE_MS });
  if (error) return { ok: false, error };
  return {
    ok: true,
    value: {
      userId: request.userId,
      email: member.email,
      passwordHash: member.passwordHash,
      method: request.confirmation.method,
      googleAuthTime: request.googleAuthTime,
    },
  };
}

/** 잠금 뒤 재시도할 때마다 확인하되, 시도 횟수는 잠금 전에만 차감한다. */
export async function recheckConfirmed(
  tx: Prisma.TransactionClient,
  confirmed: ConfirmedMember,
): Promise<WithdrawalConfirmationError | null> {
  const member = await findMember(confirmed.userId, tx);
  if (!member) return "NOT_SIGNED_IN";
  if (member.email !== confirmed.email || member.passwordHash !== confirmed.passwordHash) return "ACCOUNT_CHANGED";
  if (isAdmin(member.email)) return "ADMIN_ACCOUNT";
  if (confirmed.method === "google" && !isFreshGoogleAuth(confirmed.googleAuthTime, Date.now(), GOOGLE_MAX_AGE_MS)) {
    return "GOOGLE_CONFIRM_REQUIRED";
  }
  return null;
}
