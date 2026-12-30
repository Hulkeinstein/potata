import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { ACCOUNT_WITHDRAWAL_SOURCE } from "@/lib/member-write";
import { normalizeEmail } from "@/lib/normalize";
import { legalDocumentUpsert } from "@/lib/onboarding";
import { createLockedPassword } from "@/lib/password";
import { recomputeProductRating } from "@/lib/reviews";

// NOTE: 삭제 범위와 유예 없는 즉시 처리는 지휘 창의 기본값이며 운영 반영 전에 사용자가 확인한다.
export async function applyWithdrawal(
  tx: Prisma.TransactionClient,
  { userId, email, occurredAt }: { userId: string; email: string; occurredAt: Date },
): Promise<string[]> {
  const where = { userId };
  const reviews = await tx.review.findMany({ where, select: { productId: true } });
  const questions = await tx.question.findMany({ where, select: { productId: true } });

  await tx.userSettings.deleteMany({ where });
  await tx.wishlistItem.deleteMany({ where });
  await tx.cartItem.deleteMany({ where });
  await tx.recentTryOn.deleteMany({ where });
  await tx.adminStepUpProof.deleteMany({ where: { actorId: userId } });
  await tx.notification.deleteMany({ where: { OR: [{ recipientId: userId }, { actorId: userId }] } });
  await tx.follow.deleteMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] } });
  await tx.oOTDComment.deleteMany({ where });
  await tx.oOTDLike.deleteMany({ where });
  // 글에 딸린 댓글·좋아요와 문의에 딸린 답변만 연쇄 삭제해 다른 문의의 관리자 답변을 보존한다.
  await tx.oOTDPost.deleteMany({ where });
  await tx.question.deleteMany({ where });
  await tx.review.deleteMany({ where });

  // 집계 함수가 상품을 하나씩 잠그므로 모든 탈퇴가 같은 순서를 따른다.
  const productIds = new Set(reviews.map(({ productId }) => productId));
  for (const id of [...productIds].sort()) await recomputeProductRating(tx, id);
  for (const { productId } of questions) productIds.add(productId);

  // 이메일의 _와 %가 다른 주소까지 가리키지 않도록 패턴 비교를 피한다.
  const original = normalizeEmail(email);
  await tx.$executeRaw`DELETE FROM "VerificationCode" WHERE lower("email") = lower(${original})`;
  await tx.$executeRaw`UPDATE "CouponIssuanceBatch" SET "targetEmail" = NULL WHERE lower("targetEmail") = lower(${original})`;

  const terms = await tx.userConsent.findFirst({
    where: { userId, action: "GRANT", documentVersion: { type: "TERMS" } },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    select: { documentVersionId: true },
  });
  const documentVersionId = terms?.documentVersionId ??
    (await tx.legalDocumentVersion.upsert(legalDocumentUpsert("TERMS"))).id;

  await tx.user.update({
    where: { id: userId },
    data: {
      email: `withdrawn-${randomUUID()}@account.invalid`,
      name: "",
      passwordHash: createLockedPassword(),
      emailVerified: false,
      avatar: null,
      handle: null,
      onboardingCompletedAt: null,
    },
  });
  await tx.userConsent.create({
    data: { userId, documentVersionId, action: "WITHDRAW", source: ACCOUNT_WITHDRAWAL_SOURCE, occurredAt },
  });
  return [...productIds];
}
