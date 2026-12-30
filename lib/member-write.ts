import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const ACCOUNT_WITHDRAWAL_SOURCE = 'ACCOUNT_WITHDRAWAL';

type Members = { self?: string; others?: readonly string[]; forWithdrawal?: boolean };

export class MemberWriteError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 404 | 409,
    readonly code: 'MEMBER_GONE' | 'TARGET_GONE' | 'WRITE_RETRY',
  ) { super(message); }
}

export function memberWriteErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof MemberWriteError)) return null;
  return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status });
}

export function isWriteConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  if (error.code === 'P2034') return true;
  if (error.code !== 'P2010' || !('meta' in error)) return false;
  const meta = error.meta as { driverAdapterError?: { cause?: { originalCode?: unknown } } } | null;
  const code = meta?.driverAdapterError?.cause?.originalCode;
  return code === '40001' || code === '40P01';
}

export async function lockMembers(
  tx: Prisma.TransactionClient,
  { self, others = [], forWithdrawal }: Members,
): Promise<void> {
  const targets = [...new Set(others)].filter(id => id !== self).sort();
  const ids = self === undefined ? targets : [...targets, self].sort();
  if (!ids.length) return;

  const active = new Set<string>();
  async function lock(group: string[], mode: Prisma.Sql) {
    const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "User" WHERE "id" IN (${Prisma.join(group)}) ORDER BY "id" ${mode}
    `);
    for (const row of rows) active.add(row.id);
  }
  if (self !== undefined) {
    await lock([self], forWithdrawal ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR NO KEY UPDATE`);
  }
  // KEY SHARE는 탈퇴의 FOR UPDATE만 막는다. 상대까지 NO KEY UPDATE로 잠그면
  // 타인의 요청이 본인 저장을 막고 전체 쿠폰 발급 중에는 모든 회원의 저장이 멈춘다.
  if (targets.length) await lock(targets, Prisma.sql`FOR KEY SHARE`);
  // 잠금을 기다리는 동안 확정된 탈퇴는 다음 문장에서만 보인다.
  const withdrawals = await tx.userConsent.findMany({
    where: { userId: { in: ids }, source: ACCOUNT_WITHDRAWAL_SOURCE },
    select: { userId: true },
  });
  for (const { userId } of withdrawals) active.delete(userId);
  if (self !== undefined && !active.has(self)) {
    throw new MemberWriteError('Please sign in again.', 401, 'MEMBER_GONE');
  }
  if (others.some(id => !active.has(id))) {
    throw new MemberWriteError('Member not found.', 404, 'TARGET_GONE');
  }
}

/** 충돌 시 operation이 여러 번 호출될 수 있으므로 외부 작업은 밖에서 처리한다. */
export async function writeAsMember<T>(members: Members, operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        await lockMembers(tx, members);
        return operation(tx);
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if (!isWriteConflict(error)) throw error;
    }
  }
  throw new MemberWriteError('Please retry your request.', 409, 'WRITE_RETRY');
}
