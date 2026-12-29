/**
 * 공용 rate limit — 같은 키의 호출을 시간창 안에서 제한한다.
 *
 * 저장소는 env `RATE_LIMIT_STORE` 로 명시적으로 고른다.
 * - `db`: 공유 DB 카운터(RateLimitBucket, 고정 시간창). 인스턴스가 여러 개여도 한도가 하나다.
 *         DB 오류는 그대로 throw 한다(fail-closed — 호출한 route 가 500 을 돌려준다).
 * - `memory` 또는 미설정: 프로세스 메모리(sliding window). 인스턴스가 여러 개면 "인스턴스당" 한도가 된다.
 *         운영 DB 에 RateLimitBucket migration 을 적용하기 전에도 배포가 깨지지 않도록 미설정의 기본값이다.
 *         production 에서 미설정이면 최초 1회 경고를 남긴다.
 * 계획: docs/work-plans/shared-rate-limit.md
 */

import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type RateLimitStore = {
  /** 호출 1회를 센다. 한도 안이면 true. */
  consume(key: string, limit: number, windowMs: number): Promise<boolean>;
};

const MAX_TRACKED_KEYS = 10_000;

/** 메모리 sliding window. 막힌 호출은 소비하지 않아 시간창이 지나면 즉시 풀린다. */
export function createMemoryRateLimitStore(now: () => number = () => Date.now()): RateLimitStore {
  const buckets = new Map<string, number[]>();
  return {
    async consume(key, limit, windowMs) {
      const at = now();
      const recent = (buckets.get(key) ?? []).filter((t) => at - t < windowMs);
      if (recent.length >= limit) {
        buckets.set(key, recent);
        return false;
      }
      buckets.set(key, [...recent, at]);
      if (buckets.size > MAX_TRACKED_KEYS) {
        for (const [tracked, times] of buckets) {
          if (times.every((t) => at - t >= windowMs)) buckets.delete(tracked);
        }
      }
      return true;
    },
  };
}

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const CLEANUP_BATCH = 1000; // 정리 1회의 상한 — 요청 경로에서 도는 DELETE 가 길어지지 않게 한다

type RateLimitDb = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

function rateLimitSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("RATE_LIMIT_STORE=db 는 AUTH_SECRET(또는 NEXTAUTH_SECRET)이 필요합니다");
  return secret;
}

/**
 * DB 에 저장하는 키. 원래 키에는 이메일·IP 가 들어 있으므로 서버 비밀값 HMAC-SHA256 hex 로만 남긴다.
 * 비밀값 없는 해시는 IPv4·흔한 이메일을 사전 대입으로 되돌릴 수 있어 개인정보 보호가 되지 않는다(적대 검증 지적).
 * Web Crypto 를 쓴다 — middleware 가 Edge 로 돌아가도 깨지지 않게 node:crypto 를 피한다.
 */
export async function rateLimitStorageKey(key: string, secret: string = rateLimitSecret()): Promise<string> {
  const encoder = new TextEncoder();
  const hmacKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", hmacKey, encoder.encode(key));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * DB 고정 시간창 카운터. `INSERT … ON CONFLICT … RETURNING` 한 문장이라 동시 요청에도 정확히 센다.
 * 시간창 경계에서는 최대 2배 burst 가 가능하다(1차 방어선 용도라 허용).
 */
export function createDbRateLimitStore(db: RateLimitDb = prisma, now: () => number = () => Date.now()): RateLimitStore {
  const count = createDbCounter(db, now);
  return { consume: async (key, limit, windowMs) => (await count(key, windowMs)) <= limit };
}

/** 호출 1회를 세고 그 시간창의 누적 횟수를 돌려준다. 거부될 호출도 센다. */
type WindowCounter = (key: string, windowMs: number) => Promise<number>;

function createDbCounter(db: RateLimitDb = prisma, now: () => number = () => Date.now()): WindowCounter {
  let lastCleanupAt = 0;
  return async (key, windowMs) => {
    const at = now();
    const windowStart = new Date(Math.floor(at / windowMs) * windowMs);
    const expiresAt = new Date(windowStart.getTime() + windowMs);
    const storageKey = await rateLimitStorageKey(key);
    const rows = await db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitBucket" ("key", "windowStart", "count", "expiresAt")
      VALUES (${storageKey}, ${windowStart}, 1, ${expiresAt})
      ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
      RETURNING "count"`;
    const count = rows[0]?.count;
    if (typeof count !== "number") throw new Error("RateLimitBucket upsert가 count를 돌려주지 않았습니다");

    // 만료 행 정리 — 인스턴스마다 최대 10분에 한 번, 한 번에 최대 CLEANUP_BATCH 행. 실패하면 위 DB 오류와 같이 throw 한다.
    // 상한을 꽉 채워 지웠으면 아직 남은 만료 행이 있다는 뜻이므로 다음 호출에서 바로 이어서 지운다.
    // (요청 1건은 행을 최대 1개 만들고 정리 1회는 최대 CLEANUP_BATCH 행을 지우므로 밀린 행은 반드시 줄어든다 — 적대 검증 2회차)
    if (at - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
      lastCleanupAt = at;
      const deleted = await db.$executeRaw`
        DELETE FROM "RateLimitBucket" WHERE ctid IN (
          SELECT ctid FROM "RateLimitBucket" WHERE "expiresAt" < ${new Date(at)} LIMIT ${CLEANUP_BATCH}
        )`;
      if (deleted >= CLEANUP_BATCH) lastCleanupAt = 0;
    }
    return count;
  };
}

let store: RateLimitStore | null = null;

function resolveStore(): RateLimitStore {
  if (store) return store;
  const mode = process.env.RATE_LIMIT_STORE?.trim() ?? "";
  if (mode === "db") return (store = createDbRateLimitStore());
  if (mode !== "" && mode !== "memory") {
    throw new Error(`RATE_LIMIT_STORE 값이 올바르지 않습니다: "${mode}" (db | memory)`);
  }
  if (mode === "" && process.env.NODE_ENV === "production") {
    console.warn("[rate-limit] RATE_LIMIT_STORE 미설정 — 메모리 저장소(인스턴스당 한도)로 동작합니다.");
  }
  return (store = createMemoryRateLimitStore());
}

/** 호출을 1회 소비한다. 한도를 넘으면 false. */
export function consumeRateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  return resolveStore().consume(key, limit, windowMs);
}

/** 하루 한도의 시간창. 고정 시간창이라 UTC 자정에 새로 시작한다. */
export const DAY_MS = 24 * 60 * 60 * 1000;

let sharedCounter: WindowCounter | null = null;
let testCounts: Map<string, Map<number, number>> | null = null;

/**
 * 하루 이용 횟수를 모든 서버가 함께 센다. RATE_LIMIT_STORE 와 무관하게 항상 DB 를 쓰고,
 * DB 오류는 그대로 throw 한다(fail-closed). 거부한 호출도 세므로 count === limit + 1 이 처음 넘은 순간이다.
 */
export async function consumeSharedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ allowed: boolean; count: number }> {
  sharedCounter ??= createDbCounter();
  const count = await sharedCounter(key, windowMs);
  return { allowed: count <= limit, count };
}

export async function clearSharedRateLimit(key: string): Promise<void> {
  if (testCounts) {
    testCounts.delete(key);
    return;
  }
  const storageKey = await rateLimitStorageKey(key);
  await prisma.rateLimitBucket.deleteMany({ where: { key: storageKey } });
}

/** 테스트용: 새 메모리 저장소로 교체한다(env 와 무관). */
export function resetRateLimitsForTests(): void {
  store = createMemoryRateLimitStore();
  const counts = new Map<string, Map<number, number>>();
  testCounts = counts;
  sharedCounter = async (key, windowMs) => {
    const windows = counts.get(key) ?? new Map<number, number>();
    const start = Math.floor(Date.now() / windowMs) * windowMs;
    const next = (windows.get(start) ?? 0) + 1;
    windows.set(start, next);
    counts.set(key, windows);
    return next;
  };
}

/** 프록시 뒤에서의 호출자 IP. 알 수 없으면 "unknown"(공유 버킷으로 묶인다). */
export function clientIp(req: { headers: { get(name: string): string | null } }): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",", 1)[0]!.trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
