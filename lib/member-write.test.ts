import type { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_WITHDRAWAL_SOURCE, lockMembers, MemberWriteError, memberWriteErrorResponse, writeAsMember } from './member-write';

const transaction = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: transaction } }));

const lock = vi.fn();
const consents = vi.fn();
const tx = { $queryRaw: lock, userConsent: { findMany: consents } } as unknown as Prisma.TransactionClient;
const save = vi.fn();
const members = { self: 'B', others: ['A', 'B'] };

beforeEach(() => {
  vi.resetAllMocks();
  transaction.mockImplementation(operation => operation(tx));
  lock.mockResolvedValue([{ id: 'A' }, { id: 'B' }]);
  consents.mockResolvedValue([]);
  save.mockResolvedValue('saved');
});

describe('회원 잠금과 탈퇴 판정', () => {
  it('B·A·B를 A·B로 한 번 잠그고 같은 연결에서 탈퇴 확인 뒤 저장한다', async () => {
    await expect(writeAsMember(members, save)).resolves.toBe('saved');
    expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(lock).toHaveBeenCalledTimes(1);
    const query: Prisma.Sql = lock.mock.calls[0][0];
    expect(query.values).toEqual(['A', 'B']);
    expect(query.text.trim()).toBe('SELECT "id" FROM "User" WHERE "id" IN ($1,$2) ORDER BY "id" FOR NO KEY UPDATE');
    expect(consents).toHaveBeenCalledExactlyOnceWith({
      where: { userId: { in: ['A', 'B'] }, source: 'ACCOUNT_WITHDRAWAL' },
      select: { userId: true },
    });
    expect(save).toHaveBeenCalledExactlyOnceWith(tx);
    expect(lock).toHaveBeenCalledBefore(consents);
    expect(consents).toHaveBeenCalledBefore(save);
  });

  it('탈퇴 처리에서는 FOR UPDATE로 잠근다', async () => {
    await lockMembers(tx, { self: 'B', forWithdrawal: true });
    expect(lock.mock.calls[0][0].text.trim()).toMatch(/ORDER BY "id" FOR UPDATE$/);
    expect(lock.mock.calls[0][0].values).toEqual(['B']);
    expect(lock).toHaveBeenCalledBefore(consents);
  });

  it('잠글 회원이 없으면 질의하지 않는다', async () => {
    await lockMembers(tx, {});
    expect(lock).not.toHaveBeenCalled();
    expect(consents).not.toHaveBeenCalled();
  });

  it.each([
    ['본인', 'B', 401, 'MEMBER_GONE'],
    ['대상', 'A', 404, 'TARGET_GONE'],
  ] as const)('%s이 탈퇴했거나 없으면 저장하지 않는다', async (_, id, status, code) => {
    consents.mockResolvedValueOnce([{ userId: id }]);
    await expect(writeAsMember(members, save)).rejects.toMatchObject({ status, code });
    lock.mockResolvedValueOnce([{ id: id === 'B' ? 'A' : 'B' }]);
    await expect(writeAsMember(members, save)).rejects.toMatchObject({ status, code });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
  });

  it('마케팅 WITHDRAW는 탈퇴로 보지 않는다', async () => {
    const records = [{ userId: 'B', action: 'WITHDRAW', source: 'MARKETING' }];
    consents.mockImplementation(({ where }) => records.filter(row => row.source === where.source));
    await expect(writeAsMember({ self: 'B' }, save)).resolves.toBe('saved');
    expect(ACCOUNT_WITHDRAWAL_SOURCE).toBe('ACCOUNT_WITHDRAWAL');
  });
});

const rawError = (originalCode: string) => ({ code: 'P2010', meta: { driverAdapterError: { cause: { originalCode } } } });

describe.each([
  ['P2034', { code: 'P2034' }],
  ['P2010 / 40001', rawError('40001')],
  ['P2010 / 40P01', rawError('40P01')],
] as const)('저장 충돌 %s', (_, conflict) => {
  it('세 번 실패하면 잠금부터 다시 시작해 네 번째 결과를 반환한다', async () => {
    save.mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
    await expect(writeAsMember(members, save)).resolves.toBe('saved');
    for (const step of [transaction, lock, consents, save]) expect(step).toHaveBeenCalledTimes(4);
  });

  it('네 번 충돌하면 409로 끝낸다', async () => {
    lock.mockRejectedValue(conflict);
    await expect(writeAsMember(members, save)).rejects.toMatchObject({ status: 409, code: 'WRITE_RETRY' });
    expect(transaction).toHaveBeenCalledTimes(4);
    expect(save).not.toHaveBeenCalled();
  });
});

it('재시도 사이에 탈퇴가 확정되면 다시 저장하지 않는다', async () => {
  save.mockRejectedValueOnce({ code: 'P2034' });
  consents.mockResolvedValueOnce([]).mockResolvedValueOnce([{ userId: 'B' }]);
  await expect(writeAsMember(members, save)).rejects.toMatchObject({ status: 401, code: 'MEMBER_GONE' });
  expect(save).toHaveBeenCalledTimes(1);
});

it.each([rawError('23505'), { code: 'P2010', meta: { code: '40001' } }, new Error('failed')])(
  '충돌 이외의 오류는 재시도 없이 그대로 던진다 (#%#)', async error => {
    save.mockRejectedValue(error);
    await expect(writeAsMember(members, save)).rejects.toBe(error);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  },
);

it('회원 저장 오류만 지정된 응답으로 바꾼다', async () => {
  const response = memberWriteErrorResponse(new MemberWriteError('Retry', 409, 'WRITE_RETRY'));
  expect(response?.status).toBe(409);
  expect(await response?.json()).toEqual({ success: false, code: 'WRITE_RETRY', error: 'Retry' });
  expect(memberWriteErrorResponse(new Error('failed'))).toBeNull();
});
