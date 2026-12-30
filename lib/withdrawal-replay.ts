import "server-only";
import { isAdmin } from "@/lib/admin";
import { commerceSchemaReady } from "@/lib/commerce-schema";
import { ACCOUNT_WITHDRAWAL_SOURCE, MemberWriteError, writeAsMember } from "@/lib/member-write";
import { prisma } from "@/lib/prisma";
import { getProfileBucket, OOTD_BUCKET, REVIEW_BUCKET } from "@/lib/supabase-storage";
import { settleOrdersForWithdrawal } from "@/lib/withdrawal-orders";
import { cleanFileOnlyPhotos, cleanWithdrawnPhotos } from "@/lib/withdrawal-photos";
import { applyWithdrawal } from "@/lib/withdrawal-policy";

type WithdrawalEvent = { userId: string; occurredAt: string };

export class WithdrawalPreflightError extends Error {}

export const COMMERCE_COLUMNS = [
  "Order.requestHash", "Order.shippingAddress", "Order.currency", "Order.reservationStatus",
  "Order.reservationExpiresAt", "Order.reservationReleasedAt", "Order.reservationReleaseReason",
  "OrderReservation.id", "OrderReservation.orderId", "OrderReservation.variantId", "OrderReservation.quantity",
  "PaymentAttempt.id", "PaymentAttempt.orderId", "PaymentAttempt.provider", "PaymentAttempt.externalPaymentId",
  "PaymentAttempt.amountMinor", "PaymentAttempt.currency", "PaymentAttempt.status", "PaymentAttempt.reviewReason",
  "PaymentAttempt.createdAt", "PaymentAttempt.updatedAt",
  "PaymentEvent.id", "PaymentEvent.attemptId", "PaymentEvent.provider", "PaymentEvent.eventId",
  "PaymentEvent.externalPaymentId", "PaymentEvent.amountMinor", "PaymentEvent.currency", "PaymentEvent.requestHash",
  "PaymentEvent.kind", "PaymentEvent.result", "PaymentEvent.createdAt",
  "PaymentAttempt.reviewStatus", "PaymentAttempt.reviewRevision",
  "PaymentReviewRecord.id", "PaymentReviewRecord.attemptId", "PaymentReviewRecord.actorId",
  "PaymentReviewRecord.actorName", "PaymentReviewRecord.disposition", "PaymentReviewRecord.previousStatus",
  "PaymentReviewRecord.note", "PaymentReviewRecord.reference", "PaymentReviewRecord.expectedRevision",
  "PaymentReviewRecord.idempotencyKey", "PaymentReviewRecord.requestHash", "PaymentReviewRecord.paymentStatus",
  "PaymentReviewRecord.orderStatus", "PaymentReviewRecord.reservationStatus", "PaymentReviewRecord.reviewReason",
  "PaymentReviewRecord.createdAt",
] as const;

async function checkCommerceSchema() {
  const rows = await prisma.$queryRaw<{ name: string }[]>`
    SELECT table_name || '.' || column_name AS name
    FROM information_schema.columns WHERE table_schema = current_schema()
  `;
  const columns = new Set(rows.map(row => row.name));
  const ready = commerceSchemaReady();
  if (COMMERCE_COLUMNS.some(column => columns.has(column) !== ready)) {
    throw new WithdrawalPreflightError(
      "COMMERCE_SCHEMA_READY와 DB 주문 구조가 일치하지 않습니다. 세 주문 변경(재고 예약·결제 원장·결제 검토)이 모두 적용됐는지 확인하세요."
    );
  }
}

export async function exportWithdrawalEvents(): Promise<WithdrawalEvent[]> {
  const rows = await prisma.userConsent.findMany({
    where: { source: ACCOUNT_WITHDRAWAL_SOURCE },
    select: { userId: true, occurredAt: true },
    orderBy: { userId: "asc" },
  });
  return rows.map(({ userId, occurredAt }) => ({ userId, occurredAt: occurredAt.toISOString() }));
}

export function withdrawalPhotoTarget() {
  const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PROFILE_BUCKET"]
    .filter(name => !process.env[name]?.trim());
  if (missing.length) throw new WithdrawalPreflightError(`사진 정리에 필요한 환경변수가 없습니다: ${missing.join(", ")}`);
  const storage = new URL(process.env.SUPABASE_URL ?? "");
  if (!storage.host) throw new WithdrawalPreflightError("사진 저장소 호스트를 확인하세요.");
  return `사진 저장소 호스트 ${storage.host} / 버킷 ${OOTD_BUCKET}, ${REVIEW_BUCKET}, ${getProfileBucket()}`;
}

export async function retryWithdrawalPhotos(apply: boolean, events: unknown = []) {
  withdrawalPhotoTarget();
  validateEvents(events);
  const withdrawn = new Set((await exportWithdrawalEvents()).map(event => event.userId));
  const fileOnly = events.map(event => event.userId).filter(id => !withdrawn.has(id));
  const total = withdrawn.size + fileOnly.length;
  if (!apply) {
    const active = fileOnly.length ? await prisma.user.count({ where: { id: { in: fileOnly } } }) : 0;
    return { total, pending: 0, withdrawn: withdrawn.size, missing: fileOnly.length - active, active };
  }
  let pending = 0;
  for (const id of withdrawn) {
    if (!(await cleanWithdrawnPhotos(id)).ok) pending++;
  }
  for (const id of fileOnly) {
    if (!(await cleanFileOnlyPhotos(id)).ok) pending++;
  }
  return { total, pending };
}

// 한 파일 안의 중복은 손상으로 보고, 여러 번 내보낸 파일 사이에서만 같은 사건을 합친다.
export function mergeWithdrawalEvents(files: readonly unknown[]): WithdrawalEvent[] {
  const merged = new Map<string, WithdrawalEvent>();
  for (const events of files) {
    validateEvents(events);
    for (const event of events) {
      const previous = merged.get(event.userId);
      if (previous && previous.occurredAt !== event.occurredAt) {
        throw new WithdrawalPreflightError("사건 파일 간에 같은 회원의 탈퇴 시각이 다릅니다.");
      }
      merged.set(event.userId, event);
    }
  }
  return [...merged.values()];
}

function validateEvents(events: unknown): asserts events is WithdrawalEvent[] {
  if (!Array.isArray(events)) throw new Error("탈퇴 사건 배열이 필요합니다.");
  const ids = new Set<string>();
  for (const event of events) {
    const id = event?.userId;
    const date = event?.occurredAt;
    if (typeof id !== "string" || !id.trim() || id.trim() !== id || id === "." || id === ".." || /[\\/]/.test(id) || ids.has(id)
      || typeof date !== "string" || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date
      || Object.keys(event).length !== 2) {
      throw new Error("탈퇴 사건 형식 오류 또는 중복");
    }
    ids.add(id);
  }
}

export async function replayWithdrawals(events: unknown, apply: boolean) {
  if (!process.env.ADMIN_EMAILS?.split(",").some(email => email.trim())) {
    throw new WithdrawalPreflightError("탈퇴 재적용에 필요한 ADMIN_EMAILS가 비어 있습니다.");
  }
  validateEvents(events);
  await checkCommerceSchema();
  const counts = { applied: 0, missing: 0, skipped: 0, pending: 0, admins: 0 };
  for (const { userId, occurredAt } of events) {
    if (!apply && !await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })) {
      counts.missing++;
      continue;
    }

    try {
      const result = await writeAsMember({ self: userId, forWithdrawal: true }, async tx => {
        const { email } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
        if (isAdmin(email)) return "admin";
        if (!apply) return "preview";
        const originalTime = new Date(occurredAt);
        const orders = await settleOrdersForWithdrawal(tx, userId, originalTime);
        if (!orders.ok) return "pending";
        await applyWithdrawal(tx, { userId, email, occurredAt: originalTime });
        return "applied";
      });
      if (result === "admin") {
        counts.admins++;
        counts.pending++;
      } else if (result === "applied") counts.applied++;
      else if (result === "pending") counts.pending++;
    } catch (error) {
      if (!(error instanceof MemberWriteError && error.code === "MEMBER_GONE")) throw error;
      // 잠금 거절 뒤의 조회는 집계만 하며 다시 적용할 대상을 고르지 않는다.
      if (await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })) counts.skipped++;
      else counts.missing++;
    }
  }
  return counts;
}
