// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * DB 연결 관리 설정 검사 — 실제 DB에 연결하지 않는다.
 * pool·client 생성자를 가짜로 바꿔 넘어온 설정과 생성 횟수만 본다.
 */
type GlobalSlots = { prisma?: unknown; prismaPool?: unknown };
const slots = globalThis as unknown as GlobalSlots;

const poolConfigs: unknown[] = [];
const adapterArgs: unknown[] = [];
const clientOptions: unknown[] = [];
const attach = vi.fn();

class FakePool {
  constructor(config: unknown) {
    poolConfigs.push(config);
  }
}
class FakeAdapter {
  constructor(readonly poolOrConfig: unknown) {
    adapterArgs.push(poolOrConfig);
  }
}
class FakeClient {
  constructor(readonly options: unknown) {
    clientOptions.push(options);
  }
}

function mockDrivers(): void {
  vi.doMock("pg", () => ({ Pool: FakePool }));
  vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: FakeAdapter }));
  vi.doMock("@prisma/client", () => ({ PrismaClient: FakeClient }));
  vi.doMock("@vercel/functions/db-connections", () => ({ attachDatabasePool: attach }));
}

async function loadModule(): Promise<typeof import("./prisma")> {
  vi.resetModules();
  return import("./prisma");
}

let saved: GlobalSlots;

beforeEach(() => {
  saved = { prisma: slots.prisma, prismaPool: slots.prismaPool };
  delete slots.prisma;
  delete slots.prismaPool;
  poolConfigs.length = 0;
  adapterArgs.length = 0;
  clientOptions.length = 0;
  attach.mockClear();
  vi.stubEnv("DATABASE_URL", "postgresql://user:pw@db.invalid:5432/app");
});

afterEach(() => {
  vi.doUnmock("pg");
  vi.doUnmock("@prisma/adapter-pg");
  vi.doUnmock("@prisma/client");
  vi.doUnmock("@vercel/functions/db-connections");
  vi.unstubAllEnvs();
  vi.resetModules();
  slots.prisma = saved.prisma;
  slots.prismaPool = saved.prismaPool;
  if (saved.prisma === undefined) delete slots.prisma;
  if (saved.prismaPool === undefined) delete slots.prismaPool;
});

describe("DB 연결 관리", () => {
  it("pool을 정해진 값으로 하나 만들고 adapter에 넘긴다", async () => {
    mockDrivers();
    const { prisma } = await loadModule();

    expect(poolConfigs).toEqual([
      {
        connectionString: "postgresql://user:pw@db.invalid:5432/app",
        options: "-c timezone=UTC",
        max: 2,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 5000,
      },
    ]);
    expect(adapterArgs).toHaveLength(1);
    expect(adapterArgs[0]).toBeInstanceOf(FakePool);
    expect(adapterArgs[0]).toBe(slots.prismaPool);
    expect(prisma).toBeInstanceOf(FakeClient);
  });

  it("만든 pool을 유휴 연결 정리에 한 번 등록한다", async () => {
    mockDrivers();
    await loadModule();

    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledWith(slots.prismaPool);
  });

  it("transaction 시작 대기만 5초로 정하고 다른 값은 건드리지 않는다", async () => {
    mockDrivers();
    await loadModule();

    expect(clientOptions).toHaveLength(1);
    expect(clientOptions[0]).toEqual({
      adapter: expect.any(FakeAdapter),
      transactionOptions: { maxWait: 5000 },
    });
  });

  it.each(["production", "development", "test"])(
    "%s에서 module을 두 번 불러도 pool·등록·client가 하나뿐이다",
    async (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      mockDrivers();

      const first = await loadModule();
      const second = await loadModule();

      expect(poolConfigs).toHaveLength(1);
      expect(attach).toHaveBeenCalledTimes(1);
      expect(clientOptions).toHaveLength(1);
      expect(second.prisma).toBe(first.prisma);
    },
  );

  it("실제 pool을 등록 함수와 adapter가 그대로 받아들인다", async () => {
    const { Pool } = await vi.importActual<typeof import("pg")>("pg");
    const { PrismaPg } = await vi.importActual<typeof import("@prisma/adapter-pg")>("@prisma/adapter-pg");
    const { attachDatabasePool } = await vi.importActual<typeof import("@vercel/functions/db-connections")>(
      "@vercel/functions/db-connections",
    );
    // 생성만으로는 연결하지 않는다 — 질의를 보내지 않으므로 socket이 열리지 않는다.
    const pool = new Pool({ connectionString: "postgresql://user:pw@db.invalid:5432/app", max: 2, idleTimeoutMillis: 5000 });

    expect(() => attachDatabasePool(pool)).not.toThrow();
    // 설정 객체로 오인하면 adapter가 pool을 새로 만든다 — 넘긴 pool을 그대로 쓰는지 확인한다.
    expect(Reflect.get(new PrismaPg(pool), "externalPool")).toBe(pool);
    expect(pool.totalCount).toBe(0);
    await pool.end();
  });
});
