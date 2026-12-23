// @vitest-environment node
/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: sendEmail }));

import { prisma } from "@/lib/prisma";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { POST as resend } from "../resend/route";
import { POST as signup } from "../signup/route";
import { POST as verify } from "./route";

const enabled = process.env.RUN_SIGNUP_FLOW_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Signup integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

type Route = (request: NextRequest) => Promise<Response>;
type Browser = { readonly cookie: string; readonly code: string };

let email: string;

function call(route: Route, body: Record<string, string>, cookie = "") {
  return route(new NextRequest("http://localhost/api/auth", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(cookie && { cookie }) },
  }));
}

const lastCode = () => sendEmail.mock.calls.at(-1)![1] as string;
const otherCode = (code: string) => (code === "11111111" ? "22222222" : "11111111");
const account = () => prisma.user.findUniqueOrThrow({ where: { email } });

/** 브라우저 하나가 가입을 시작하고, 받은 표식과 번호를 갖는다. */
async function startSignup(password: string): Promise<Browser> {
  const response = await call(signup, { email, password });
  expect(response.status).toBe(200);
  return { cookie: response.headers.get("set-cookie")!.split(";", 1)[0]!, code: lastCode() };
}

beforeEach(() => {
  if (!enabled) return;
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  sendEmail.mockResolvedValue({ success: true });
  resetRateLimitsForTests();
  email = `signup-flow-${randomUUID()}@example.test`;
});
afterEach(async () => {
  if (!enabled) return;
  vi.restoreAllMocks();
  await prisma.verificationCode.deleteMany({ where: { email } });
  await prisma.user.deleteMany({ where: { email } });
});

describe.skipIf(!enabled)("signup flow on isolated PostgreSQL", () => {
  it("동시에 확인해도 가입 1건당 5번까지만 비교한다", async () => {
    const browser = await startSignup("password-one");

    const responses = await Promise.all(Array.from({ length: 20 }, () =>
      call(verify, { email, code: otherCode(browser.code) }, browser.cookie)));

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 400)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(15);
    expect((await prisma.verificationCode.findFirstOrThrow({ where: { email } })).attempts).toBe(5);
    expect((await call(verify, { email, code: browser.code }, browser.cookie)).status).toBe(429);
    expect((await account()).emailVerified).toBe(false);
  });

  it("같은 이메일로 나중에 시작한 가입이 있어도 자기 브라우저의 비밀번호로 확정한다", async () => {
    const first = await startSignup("password-first");
    await startSignup("password-second");

    expect((await call(verify, { email, code: first.code }, first.cookie)).status).toBe(200);

    const user = await account();
    expect(user.emailVerified).toBe(true);
    expect(await bcrypt.compare("password-first", user.passwordHash!)).toBe(true);
    expect(await prisma.verificationCode.count({ where: { email } })).toBe(0);
  });

  it("새 이메일로 동시에 가입해도 모두 이어서 진행할 수 있다", async () => {
    const responses = await Promise.all(["password-one", "password-two"].map((password) => call(signup, { email, password })));

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await prisma.verificationCode.count({ where: { email } })).toBe(2);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it("다른 브라우저의 번호로는 확정되지 않는다", async () => {
    const first = await startSignup("password-first");
    const second = await startSignup("password-second");
    // 두 번호가 우연히 같으면 비교할 수 없으므로 한쪽을 고정한다.
    const secondCode = otherCode(first.code);
    await prisma.verificationCode.updateMany({ where: { email, code: second.code }, data: { code: secondCode } });

    expect((await call(verify, { email, code: first.code }, second.cookie)).status).toBe(400);
    expect((await call(verify, { email, code: secondCode }, first.cookie)).status).toBe(400);
    expect(await account()).toMatchObject({ emailVerified: false, passwordHash: null });
  });

  it("그 사이 다른 경로로 인증된 계정은 바꾸지 않는다", async () => {
    const browser = await startSignup("password-one");
    await prisma.user.update({ where: { email }, data: { emailVerified: true, name: "Existing", passwordHash: "existing-hash" } });

    expect((await call(verify, { email, code: browser.code }, browser.cookie)).status).toBe(409);
    expect(await account()).toMatchObject({ emailVerified: true, name: "Existing", passwordHash: "existing-hash" });
  });

  it("맞는 번호를 동시에 보내도 한 번만 확정한다", async () => {
    const browser = await startSignup("password-one");

    const responses = await Promise.all([1, 2, 3].map(() => call(verify, { email, code: browser.code }, browser.cookie)));

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect((await account()).emailVerified).toBe(true);
  });

  it("만료 뒤 재발송하면 같은 표식으로 이어지고 확인 횟수도 이어진다", async () => {
    const browser = await startSignup("password-one");
    expect((await call(verify, { email, code: otherCode(browser.code) }, browser.cookie)).status).toBe(400);
    await prisma.verificationCode.updateMany({ where: { email }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(verify, { email, code: browser.code }, browser.cookie)).status).toBe(410);

    expect((await call(resend, { email }, browser.cookie)).status).toBe(200);

    const entries = await prisma.verificationCode.findMany({ where: { email } });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.attempts).toBe(1);
    expect((await call(verify, { email, code: lastCode() }, browser.cookie)).status).toBe(200);
    expect(await bcrypt.compare("password-one", (await account()).passwordHash!)).toBe(true);
  });
});
