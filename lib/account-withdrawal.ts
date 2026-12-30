import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { ACCOUNT_WITHDRAWAL_SOURCE, MemberWriteError, writeAsMember } from "@/lib/member-write";
import { prisma } from "@/lib/prisma";
import { logServerError } from "@/lib/server-log";
import { confirmWithdrawal, recheckConfirmed, type WithdrawalRequest } from "@/lib/withdrawal-confirmation";
import { settleOrdersForWithdrawal } from "@/lib/withdrawal-orders";
import { cleanWithdrawnPhotos } from "@/lib/withdrawal-photos";
import { applyWithdrawal } from "@/lib/withdrawal-policy";

type WithdrawalError = NonNullable<Awaited<ReturnType<typeof recheckConfirmed>>> | "ORDER_IN_PROGRESS";

// 거절도 예외로 transaction을 빠져나와야 앞선 쓰기가 취소된다.
class WithdrawalRefused extends Error {
  constructor(readonly reason: WithdrawalError) { super(reason); }
}

function invalidate(refresh: () => void) {
  try {
    refresh();
  } catch (error) {
    logServerError("[account-withdrawal] cache", error);
  }
}

export async function withdrawAccount(request: WithdrawalRequest): Promise<
  { ok: true; value: { userId: string; cleanupPending: boolean } } | { ok: false; error: WithdrawalError }
> {
  const confirmed = await confirmWithdrawal(request);
  if (!confirmed.ok) {
    // 이미 탈퇴한 회원은 비식별화로 인해 잠금 전 본인 확인부터 실패할 수 있다.
    const withdrawn = await prisma.userConsent.findFirst({
      where: { userId: request.userId, source: ACCOUNT_WITHDRAWAL_SOURCE },
      select: { id: true },
    });
    return withdrawn ? { ok: false, error: "NOT_SIGNED_IN" } : confirmed;
  }

  const { userId, email } = confirmed.value;
  let productIds: string[];
  try {
    productIds = await writeAsMember({ self: userId, forWithdrawal: true }, async (tx) => {
      const refusal = await recheckConfirmed(tx, confirmed.value);
      if (refusal) throw new WithdrawalRefused(refusal);
      const occurredAt = new Date();
      const orders = await settleOrdersForWithdrawal(tx, userId, occurredAt);
      if (!orders.ok) throw new WithdrawalRefused(orders.reason);
      return applyWithdrawal(tx, { userId, email, occurredAt });
    });
  } catch (error) {
    if (error instanceof WithdrawalRefused) return { ok: false, error: error.reason };
    if (error instanceof MemberWriteError && error.code === "MEMBER_GONE") {
      return { ok: false, error: "NOT_SIGNED_IN" };
    }
    throw error;
  }

  invalidate(() => revalidateTag("products", { expire: 0 }));
  for (const id of productIds) invalidate(() => revalidatePath(`/product/${id}`));
  const cleanup = await cleanWithdrawnPhotos(userId);
  return { ok: true, value: { userId, cleanupPending: !cleanup.ok } };
}
