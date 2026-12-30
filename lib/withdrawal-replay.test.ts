// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMMERCE_COLUMNS, mergeWithdrawalEvents, replayWithdrawals, retryWithdrawalPhotos, WithdrawalPreflightError,
} from "./withdrawal-replay";

const mocks = vi.hoisted(() => ({
  schema: vi.fn(), user: vi.fn(), transaction: vi.fn(), consents: vi.fn(), clean: vi.fn(),
  count: vi.fn(), settle: vi.fn(), apply: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $queryRaw: mocks.schema, $transaction: mocks.transaction, user: { findUnique: mocks.user, count: mocks.count },
  userConsent: { findMany: mocks.consents },
} }));
vi.mock("@/lib/withdrawal-orders", () => ({ settleOrdersForWithdrawal: mocks.settle }));
vi.mock("@/lib/withdrawal-policy", () => ({ applyWithdrawal: mocks.apply }));
vi.mock("@/lib/withdrawal-photos", () => ({
  cleanWithdrawnPhotos: mocks.clean, cleanFileOnlyPhotos: mocks.clean,
}));

const event = { userId: "abc", occurredAt: "2026-02-03T04:05:06.789Z" };
const events = [event];

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAILS", "other@example.test, Admin@Example.test ");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function migrationColumns(directory: string) {
  const sql = readFileSync("prisma/migrations/" + directory + "/migration.sql", "utf8");
  const columns: string[] = [];
  for (const [, kind, table, body] of sql.matchAll(/(ALTER|CREATE)\s+TABLE\s+"([^"]+)"([^;]*);/gi)) {
    const pattern = kind.toUpperCase() === "ALTER" ? /ADD\s+COLUMN\s+"([^"]+)"/gi : /^\s*"([^"]+)"/gm;
    for (const [, column] of body.matchAll(pattern)) columns.push(table + "." + column);
  }
  return columns;
}

describe("탈퇴 재적용 전 주문 구조 대조", () => {
  const reservations = migrationColumns("20261201120000_order_reservations");
  const ledger = migrationColumns("20261201130000_payment_ledger");
  const reviews = migrationColumns("20261201140000_payment_reviews");
  const all = [...reservations, ...ledger, ...reviews];

  it("검사 목록이 세 migration에서 추가한 열과 정확히 일치한다", () => {
    expect([...COMMERCE_COLUMNS].sort()).toEqual([...all].sort());
  });

  it.each([false, true])("표시가 %s일 때 반대 구조와 일부만 적용된 구조를 모두 거절한다", async ready => {
    vi.stubEnv("COMMERCE_SCHEMA_READY", String(ready));
    const mismatches = [
      ready ? [] : all, reservations, [...reservations, ...ledger],
      ...["PaymentAttempt.", "PaymentEvent."].map(prefix =>
        all.filter(name => name.startsWith(prefix) !== ready)),
      ...all.map(column => ready ? all.filter(name => name !== column) : [column]),
    ];
    for (const columns of mismatches) {
      mocks.schema.mockResolvedValue(columns.map(name => ({ name })));
      for (const apply of [false, true]) {
        await expect(replayWithdrawals(events, apply)).rejects.toThrow(WithdrawalPreflightError);
      }
    }
    expect(mocks.schema).toHaveBeenCalledTimes(mismatches.length * 2);
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([false, true])("표시와 실제 구조가 일치하면 미리보기를 허용한다 (%s)", async ready => {
    vi.stubEnv("COMMERCE_SCHEMA_READY", String(ready));
    mocks.schema.mockResolvedValue(["Order.id", ...(ready ? all : [])].map(name => ({ name })));
    mocks.user.mockResolvedValue(null);
    expect(await replayWithdrawals(events, false)).toEqual({ applied: 0, missing: 1, skipped: 0, pending: 0, admins: 0 });
    expect(mocks.schema).toHaveBeenCalledTimes(1);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe.each([false, true])("관리자 보호 (실행 %s)", apply => {
  it.each([undefined, "", "  , "])("관리자 목록이 비면 DB에 접근하지 않는다 (%s)", async value => {
    vi.stubEnv("ADMIN_EMAILS", value);
    await expect(replayWithdrawals(events, apply)).rejects.toThrow("ADMIN_EMAILS");
    expect(mocks.schema).not.toHaveBeenCalled();
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("잠금 뒤 읽은 이메일이 관리자이면 주문과 회원 정보를 건드리지 않고 남은 회원으로 센다", async () => {
    vi.stubEnv("COMMERCE_SCHEMA_READY", "false");
    mocks.schema.mockResolvedValue([]);
    mocks.user.mockResolvedValue({ id: event.userId, email: "member@example.test", consents: [] });
    const lock = vi.fn().mockResolvedValue([{ id: event.userId }]);
    const read = vi.fn().mockResolvedValue({ email: "admin@example.test" });
    mocks.consents.mockResolvedValue([]);
    mocks.transaction.mockImplementation(operation => operation({
      $queryRaw: lock, userConsent: { findMany: mocks.consents }, user: { findUniqueOrThrow: read },
    }));
    expect(await replayWithdrawals(events, apply)).toEqual({ applied: 0, missing: 0, skipped: 0, pending: 1, admins: 1 });
    expect(lock.mock.calls[0][0].text.trim()).toMatch(/FOR UPDATE$/);
    expect(lock).toHaveBeenCalledBefore(mocks.consents);
    expect(mocks.consents).toHaveBeenCalledBefore(read);
    expect(mocks.settle).not.toHaveBeenCalled();
    expect(mocks.apply).not.toHaveBeenCalled();
  });
});

describe("여러 복원 시점의 탈퇴 사건", () => {
  const other = { ...event, userId: "def" };

  it("이전 파일에만 있는 회원도 포함하고 같은 시각의 사건은 한 번만 센다", async () => {
    const merged = mergeWithdrawalEvents([events, [other], [{ ...other }]]);
    expect(merged).toEqual([event, other]);
    vi.stubEnv("COMMERCE_SCHEMA_READY", "false");
    mocks.schema.mockResolvedValue([]);
    mocks.user.mockResolvedValue(null);
    mocks.consents.mockResolvedValue([]);
    expect(await replayWithdrawals(merged, false)).toMatchObject({ missing: 2 });
    vi.stubEnv("SUPABASE_URL", "https://storage.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
    vi.stubEnv("SUPABASE_PROFILE_BUCKET", "profiles");
    mocks.count.mockResolvedValue(0);
    expect(await retryWithdrawalPhotos(false, merged)).toEqual({ total: 2, pending: 0, withdrawn: 0, missing: 2, active: 0 });
  });

  it.each([
    { second: [{ ...event, userId: "." }], error: /형식/ },
    { second: [{ ...event, userId: ".." }], error: /형식/ },
    { second: [other, { ...event, occurredAt: "2026-02-03T04:05:06.790Z" }], error: /시각/ },
    { second: [other, { ...event, extra: true }], error: /형식/ },
    { second: [other, other], error: /중복/ },
    { second: other, error: /배열/ },
  ])("두 번째 파일 오류($error)는 첫 회원을 처리하기 전에 거절한다", async ({ second, error }) => {
    const files = [events, second];
    for (const apply of [false, true]) {
      const replay = async () => replayWithdrawals(mergeWithdrawalEvents(files), apply);
      const photos = async () => retryWithdrawalPhotos(apply, mergeWithdrawalEvents(files));
      await expect(replay()).rejects.toThrow(error);
      await expect(photos()).rejects.toThrow(error);
    }
    expect(mocks.schema).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.consents).not.toHaveBeenCalled();
    expect(mocks.clean).not.toHaveBeenCalled();
  });
});
