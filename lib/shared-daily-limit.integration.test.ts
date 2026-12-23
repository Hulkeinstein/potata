/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { consumeSharedRateLimit, DAY_MS, rateLimitStorageKey } from "./rate-limit";

const enabled = process.env.RUN_SHARED_DAILY_LIMIT_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Daily limit integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

const usedKeys: string[] = [];
function newKey(): string {
  const key = `it-daily:${randomUUID()}`;
  usedKeys.push(key);
  return key;
}

afterEach(async () => {
  vi.useRealTimers();
  if (!enabled) return;
  const stored = await Promise.all(usedKeys.splice(0).map((key) => rateLimitStorageKey(key)));
  await prisma.rateLimitBucket.deleteMany({ where: { key: { in: stored } } });
  vi.unstubAllEnvs();
});

describe.skipIf(!enabled)("consumeSharedRateLimit (실 DB)", () => {
  it("동시 요청 30건 중 정확히 10건만 허용한다", async () => {
    const key = newKey();
    const results = await Promise.all(Array.from({ length: 30 }, () => consumeSharedRateLimit(key, 10, DAY_MS)));
    expect(results.filter((result) => result.allowed)).toHaveLength(10);
    expect(results.map((result) => result.count).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it("RATE_LIMIT_STORE가 memory여도 DB에 기록한다", async () => {
    vi.stubEnv("RATE_LIMIT_STORE", "memory");
    const key = newKey();
    await consumeSharedRateLimit(key, 10, DAY_MS);
    const rows = await prisma.rateLimitBucket.findMany({ where: { key: await rateLimitStorageKey(key) } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 1 });
  });

  it("UTC 날짜가 바뀌면 새로 센다", async () => {
    // Date만 바꾼다 — DB 연결이 쓰는 timer는 그대로 둔다. 만료 정리가 지우지 않도록 앞날의 날짜를 쓴다.
    vi.useFakeTimers({ toFake: ["Date"] });
    const key = newKey();
    vi.setSystemTime(new Date("2099-01-01T23:59:59.000Z"));
    expect(await consumeSharedRateLimit(key, 1, DAY_MS)).toEqual({ allowed: true, count: 1 });
    expect(await consumeSharedRateLimit(key, 1, DAY_MS)).toEqual({ allowed: false, count: 2 });
    vi.setSystemTime(new Date("2099-01-02T00:00:00.000Z"));
    expect(await consumeSharedRateLimit(key, 1, DAY_MS)).toEqual({ allowed: true, count: 1 });
  });
});
