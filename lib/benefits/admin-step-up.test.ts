import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), updateMany: vi.fn(), writeAsMember: vi.fn() }));
vi.mock("@/lib/member-write", () => ({ writeAsMember: mocks.writeAsMember }));

beforeEach(() => {
  mocks.writeAsMember.mockImplementation((_members, operation) =>
    operation({ adminStepUpProof: { create: mocks.create, updateMany: mocks.updateMany } }));
});

import { consumeGoogleStepUp, startGoogleStepUp, verifyGoogleStepUp } from "./admin-step-up";

describe("admin Google step-up", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["발급", () => startGoogleStepUp("admin-1")],
    ["검증", () => verifyGoogleStepUp("admin-1", "token")],
    ["소비", () => consumeGoogleStepUp("admin-1", "token")],
  ] as const)("탈퇴한 관리자의 증표 %s을 차단한다", async (_, run) => {
    const gone = new Error("MEMBER_GONE");
    mocks.writeAsMember.mockRejectedValueOnce(gone);
    await expect(run()).rejects.toBe(gone);
    expect(mocks.writeAsMember).toHaveBeenCalledWith({ self: "admin-1" }, expect.any(Function));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("짧은 수명의 actor-bound proof를 만든다 when Google 재인증을 시작한다", async () => {
    mocks.create.mockResolvedValue({});
    const token = await startGoogleStepUp("admin-1");
    expect(token.length).toBeGreaterThan(20);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: "admin-1", scope: "BENEFITS_WRITE" }) }));
  });

  it("한 번만 소비한다 when 검증된 proof를 쓴다", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await verifyGoogleStepUp("admin-1", "token")).toBe(true);
    expect(await consumeGoogleStepUp("admin-1", "token")).toBe(true);
    expect(await consumeGoogleStepUp("admin-1", "token")).toBe(false);
  });
});

describe('step-up scope isolation', () => {
  beforeEach(() => vi.clearAllMocks());
  it('issues payment proofs independently of the benefits default', async () => {
    await startGoogleStepUp('admin-1', 'PAYMENT_REVIEW_WRITE');
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ scope: 'PAYMENT_REVIEW_WRITE' }) }));
  });
  it('cannot consume or verify a payment-scoped proof in the benefits scope', async () => {
    mocks.updateMany.mockImplementation(({ where }) => Promise.resolve({ count: where.scope === 'PAYMENT_REVIEW_WRITE' ? 1 : 0 }));
    expect(await verifyGoogleStepUp('admin-1', 'payment-token')).toBe(false);
    expect(await consumeGoogleStepUp('admin-1', 'payment-token')).toBe(false);
    expect(await verifyGoogleStepUp('admin-1', 'payment-token', 'PAYMENT_REVIEW_WRITE')).toBe(true);
    expect(await consumeGoogleStepUp('admin-1', 'payment-token', 'PAYMENT_REVIEW_WRITE')).toBe(true);
  });
});
