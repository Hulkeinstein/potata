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
  lock.mockImplementation((query: Prisma.Sql) => query.values.map(id => ({ id })));
  consents.mockResolvedValue([]);
  save.mockResolvedValue('saved');
});

describe('회원 잠금과 탈퇴 판정', () => {
  it('본인을 먼저 잠그고 중복 없는 상대를 한 번에 잠근 뒤 같은 연결에서 탈퇴를 확인한다', async () => {
    await expect(writeAsMember({ self: 'B', others: ['C', 'A', 'B', 'A'] }, save)).resolves.toBe('saved');
    expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(lock).toHaveBeenCalledTimes(2);
    const [[self], [others]] = lock.mock.calls;
    expect(self.values).toEqual(['B']);
    expect(self.text.trim()).toBe('SELECT "id" FROM "User" WHERE "id" IN ($1) ORDER BY "id" FOR NO KEY UPDATE');
    expect(others.values).toEqual(['A', 'C']);
    expect(others.text.trim()).toBe('SELECT "id" FROM "User" WHERE "id" IN ($1,$2) ORDER BY "id" FOR KEY SHARE');
    expect(consents).toHaveBeenCalledExactlyOnceWith({
      where: { userId: { in: ['A', 'B', 'C'] }, source: 'ACCOUNT_WITHDRAWAL' },
      select: { userId: true },
    });
    expect(save).toHaveBeenCalledExactlyOnceWith(tx);
    expect(lock.mock.invocationCallOrder[1]).toBeLessThan(consents.mock.invocationCallOrder[0]);
    expect(consents).toHaveBeenCalledBefore(save);
  });

  it('탈퇴 처리에서는 FOR UPDATE로 잠근다', async () => {
    await lockMembers(tx, { self: 'B', others: ['B'], forWithdrawal: true });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(lock.mock.calls[0][0].text.trim()).toMatch(/ORDER BY "id" FOR UPDATE$/);
    expect(lock.mock.calls[0][0].values).toEqual(['B']);
    expect(lock).toHaveBeenCalledBefore(consents);
  });

  it('상대만 잠글 때도 KEY SHARE를 쓰고 본인과 상대가 모두 탈퇴하면 본인 오류가 우선이다', async () => {
    await lockMembers(tx, { others: ['B', 'A', 'B'] });
    expect(lock).toHaveBeenCalledTimes(1);
    expect(lock.mock.calls[0][0].text.trim()).toMatch(/ORDER BY "id" FOR KEY SHARE$/);
    expect(lock.mock.calls[0][0].values).toEqual(['A', 'B']);
    consents.mockResolvedValue([{ userId: 'A' }, { userId: 'B' }]);
    await expect(writeAsMember(members, save)).rejects.toMatchObject({ status: 401, code: 'MEMBER_GONE' });
    expect(save).not.toHaveBeenCalled();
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
    lock.mockImplementation((query: Prisma.Sql) => query.values.filter(value => value !== id).map(id => ({ id })));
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

describe('연결을 잡기 전 회원별 대기', () => {
  const queues = globalThis as typeof globalThis & { memberWriteQueues?: Map<string, Set<() => void>> };

  it('확정까지 기다린 뒤 호출 순서로 시작하고 다른 회원과 본인 없는 저장은 바로 시작한다', async () => {
    const commit = Promise.withResolvers<void>();
    const order: string[] = [];
    transaction.mockImplementationOnce(async run => {
      const result = await run(tx);
      await commit.promise;
      return result;
    });
    const first = writeAsMember(members, save);
    const second = writeAsMember(members, async () => order.push('second'));
    const third = writeAsMember(members, async () => order.push('third'));
    await Promise.all([writeAsMember({ self: 'A' }, save), writeAsMember({}, save)]);
    expect(transaction).toHaveBeenCalledTimes(3);
    expect(order).toEqual([]);
    expect(queues.memberWriteQueues?.size).toBe(1);
    commit.resolve();
    await Promise.all([first, second, third]);
    expect(order).toEqual(['second', 'third']);
    expect(queues.memberWriteQueues?.size).toBe(0);
  });

  it('충돌 재시도까지 차례를 유지하고 앞 저장이 실패해도 다음을 진행한다', async () => {
    const order: string[] = [];
    const first = writeAsMember(members, async () => {
      order.push('first');
      if (order.length === 1) throw { code: 'P2034' };
      throw new Error('failed');
    });
    const second = writeAsMember(members, async () => order.push('second'));
    await expect(first).rejects.toThrow('failed');
    await second;
    expect(order).toEqual(['first', 'first', 'second']);
    expect(queues.memberWriteQueues?.size).toBe(0);
  });

  it('10초 넘게 기다린 요청만 409로 끝내고 뒤 차례가 앞을 추월하지 않는다', async () => {
    vi.useFakeTimers();
    try {
      const commit = Promise.withResolvers<void>();
      const first = writeAsMember(members, () => commit.promise);
      const timeout = expect(writeAsMember(members, save)).rejects.toMatchObject({ status: 409, code: 'WRITE_RETRY' });
      await vi.advanceTimersByTimeAsync(5000);
      const last = writeAsMember(members, save);
      await vi.advanceTimersByTimeAsync(5001);
      await timeout;
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(save).not.toHaveBeenCalled();
      commit.resolve();
      await first;
      await expect(last).resolves.toBe('saved');
      expect(transaction).toHaveBeenCalledTimes(2);
      expect(queues.memberWriteQueues?.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe.each([
  ['P2034', { code: 'P2034' }],
  ['P2010 / 40001', rawError('40001')],
  ['P2010 / 40P01', rawError('40P01')],
] as const)('저장 충돌 %s', (_, conflict) => {
  it('세 번 실패하면 잠금부터 다시 시작해 네 번째 결과를 반환한다', async () => {
    save.mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
    await expect(writeAsMember(members, save)).resolves.toBe('saved');
    expect(lock).toHaveBeenCalledTimes(8);
    for (const step of [transaction, consents, save]) expect(step).toHaveBeenCalledTimes(4);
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
