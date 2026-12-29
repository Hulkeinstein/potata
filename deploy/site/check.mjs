import { execFile, spawn, spawnSync } from "node:child_process";
import { randomBytes, X509Certificate } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { createServer } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import sharp from "sharp";

const DIR = import.meta.dirname;
const ENV_FILE = join(DIR, ".env.check");
const CERT_FILE = join(DIR, "caddy-root.pem");
const ORIGIN = "https://localhost:15533";
const NODE_IMAGE = "node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb";
const PROJECT = ["compose", "-p", "potata-site-check"];
const COMPOSE = [...PROJECT, "--env-file", ENV_FILE, "-f", "docker-compose.check.yml"];
const HOSTS = new Set(["db", "fake-outside", "localhost"]);
const SLOW_IMAGE = "https://fake-outside.invalid/slow-260.jpg";
const NEVER_IMAGE = "https://fake-outside.invalid/never.jpg";
const LOGIN_WINDOW_MS = 600_000;

function allowedUrl(text) {
  const url = URL.parse(text);
  // 쿼리의 host가 접속 주소를 덮어쓸 수 있다.
  return url && HOSTS.has(url.hostname) &&
    ![...url.searchParams.keys()].some((key) => /^host(addr)?$/i.test(key));
}

function unsafeAddress(value, required) {
  if (!value || value === "true" || value === "false") return false;
  const urls = /[a-z][\w+.-]*:\/\/[^\s,"'<>;]*/gi;
  let found = false;
  for (const [text] of value.matchAll(urls)) {
    if (!allowedUrl(text) || text.indexOf("://") !== text.lastIndexOf("://")) return true;
    found = true;
  }
  const rest = value.replace(urls, " ");
  if (rest.includes("://")) return true;
  for (const match of rest.matchAll(/\b(?:host(?:addr)?|server)\s*=\s*["']?([^\s;"']*)/gi)) {
    if (!HOSTS.has(match[1])) return true;
    found = true;
  }
  for (const part of rest.split(/[\s;]+/)) {
    if (!part || /^\/(?!\/)/.test(part) || /^[^@:/]+@[^@:/]+$/.test(part)) continue;
    if (HOSTS.has(part)) {
      found = true;
      continue;
    }
    if (/^(?:\/\/|[^:]+:[^@]*@|(?:[\w.-]+|\[[^\]]+\]):\d+)/.test(part)) {
      if (!allowedUrl(part.startsWith("//") ? `http:${part}` : `http://${part}`)) return true;
      found = true;
    } else if (/(?:[\w-]+\.)+[a-z]+\b|\b(?:\d{1,3}\.){3}\d{1,3}\b/i.test(part)) {
      return true;
    }
  }
  return required && !found;
}

export function addressProblems(env) {
  const problems = [];
  for (const [name, value] of Object.entries(env)) {
    const required = /(?:URL|URI|HOST|ENDPOINT|DSN)$/i.test(name);
    if (String(value ?? "").split(",").some((part) => unsafeAddress(part.trim(), required))) {
      problems.push(`${name} 주소 거절`);
    }
  }
  return problems;
}

export function composeProblems(config) {
  const problems = [];
  if (config.networks?.inside?.internal !== true) problems.push("inside 격리 필요");
  const services = config.services;
  const caddy = services.caddy;
  const port = caddy?.ports?.[0];
  if (caddy?.ports?.length !== 1 || port.host_ip !== "127.0.0.1" || port.published !== "15533" ||
      port.target !== 15533 || port.protocol !== "tcp") problems.push("caddy port 거절");
  const aliases = caddy?.networks?.inside?.aliases;
  if (aliases?.length !== 1 || aliases[0] !== "api.replicate.com") problems.push("caddy 별명 거절");
  if (!Object.hasOwn(caddy?.networks ?? {}, "edge")) problems.push("caddy edge 필요");
  for (const [name, service] of Object.entries(services)) {
    if (name === "site" && Object.hasOwn(service.environment ?? {}, "TEST_PASSWORD")) problems.push("site TEST_PASSWORD 전달 거절");
    for (const env of [service.environment, service.build?.args]) {
      for (const problem of addressProblems(env ?? {})) problems.push(`${name} ${problem}`);
    }
    if ("extra_hosts" in service || "network_mode" in service || (name !== "caddy" && service.ports?.length)) {
      problems.push(`${name} 연결 거절`);
    }
    const networks = service.networks ?? {};
    if (!Object.hasOwn(networks, "inside")) problems.push(`${name} inside 필요`);
    for (const [network, options] of Object.entries(networks)) {
      if (network !== "inside" && !(name === "caddy" && network === "edge")) problems.push(`${name} 망 거절`);
      if (options?.aliases?.length && !(name === "caddy" && network === "inside")) problems.push(`${name} 별명 거절`);
    }
  }
  return problems;
}

function createEnv(badAddress) {
  const secret = () => randomBytes(32).toString("hex");
  const password = secret();
  const host = badAddress ? "db.example.invalid" : "db";
  const env = {
    POSTGRES_PASSWORD: password,
    DATABASE_URL: `postgresql://potata:${password}@${host}:5432/potata`,
    AUTH_SECRET: secret(),
    AUTH_GOOGLE_SECRET: secret(),
    SUPABASE_SERVICE_ROLE_KEY: secret(),
    REPLICATE_API_TOKEN: secret(),
    TEST_PASSWORD: secret(),
  };
  const lines = Object.entries(env).map(([name, value]) => `${name}=${value}\n`);
  writeFileSync(ENV_FILE, lines.join(""), { flag: "wx", mode: 0o600 });
  return env;
}

function seedSql(password) {
  const hash = bcrypt.hashSync(password, 10);
  const users = ["member1", "member2", "member3", "member4", "admin"].map((name) =>
    `('${name}', '${name}@potata-check.invalid', '${name}', '${hash}', true, now(), now())`);
  return `BEGIN;
    INSERT INTO "User" ("id", "email", "name", "passwordHash", "emailVerified", "onboardingCompletedAt", "updatedAt")
    VALUES ${users.join(",\n")};
    INSERT INTO "Product" ("id", "name", "brand", "price", "imageUrl", "category", "updatedAt") VALUES
      ('1', 'Basic', 'Potata', 100, '/home-banner.jpg', 'tops', now()),
      ('2', 'Slow', 'Potata', 100, '${SLOW_IMAGE}', 'tops', now()),
      ('3', 'Never', 'Potata', 100, '${NEVER_IMAGE}', 'tops', now());
    COMMIT;\n`;
}

function dockerEnv() {
  const env = {};
  for (const key of ["PATH", "SystemRoot", "USERPROFILE", "ProgramFiles", "ProgramData", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

function runDocker(args, sql) {
  return spawnSync("docker", args, {
    cwd: DIR, env: dockerEnv(), encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
    stdio: [sql ? "pipe" : "ignore", "pipe", "pipe"], input: sql,
  });
}

function docker(args, sql) {
  const result = runDocker(args, sql);
  if (result.error || result.status !== 0) {
    // 설정과 실행 환경은 stdout에, 실패한 SQL은 stderr의 여러 줄에 담길 수 있다.
    let error = result.stderr?.trim() || result.error?.code || `docker 종료 ${result.status ?? result.signal}`;
    if (sql) error = error.split("\n").find((line) => /^ERROR:/.test(line)) ?? error.split("\n")[0];
    console.error(error.replace(/postgresql:\/\/\S+|[a-f0-9]{64}|\$2[aby]\$\S+/gi, "***").slice(-1200));
    throw new Error();
  }
  return result.stdout;
}

function compose(args, sql) {
  return docker([...COMPOSE, ...args], sql);
}

function down() {
  docker([...PROJECT, "down", "--volumes", "--remove-orphans"]);
  rmSync(CERT_FILE, { force: true });
  rmSync(ENV_FILE, { force: true });
}

function portFree() {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(15533, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

async function up(badAddress, step) {
  step("설정 준비");
  if (existsSync(ENV_FILE) || !(await portFree())) {
    console.error("먼저 down을 실행하세요.");
    return 1;
  }
  const env = createEnv(badAddress);
  step("설정 검사");
  const problems = composeProblems(JSON.parse(compose(["config", "--format", "json"])));
  if (problems.length) {
    console.error(problems.join("\n"));
    rmSync(ENV_FILE);
    throw new Error();
  }
  step("이미지 만들기");
  compose(["build"]);
  const start = ["up", "-d", "--wait", "--wait-timeout", "150"];
  step("DB와 시험 서버 켜기");
  compose([...start, "db", "fake-outside", "caddy"]);
  step("인증서 확인");
  const pem = compose(["exec", "-T", "caddy", "cat", "/data/caddy/pki/authorities/local/root.crt"]);
  const cert = new X509Certificate(pem);
  if (!cert.ca) throw new Error();
  writeFileSync(CERT_FILE, cert.toString(), { flag: "wx" });
  step("DB 구조 적용");
  compose(["run", "--rm", "migrate"]);
  step("시험 자료 입력");
  compose(["exec", "-T", "db", "psql", "-v", "ON_ERROR_STOP=1", "-U", "potata", "-d", "potata"], seedSql(env.TEST_PASSWORD));
  step("사이트 켜기");
  compose([...start, "site"]);
  step("실행 환경 검사");
  try {
    const actual = JSON.parse(compose(["exec", "-T", "site", "node", "-e", "console.log(JSON.stringify(process.env))"]));
    const errors = addressProblems(actual);
    for (const name of Object.keys(actual)) {
      if (name.startsWith("VERCEL") || name === "TEST_PASSWORD") errors.push(`${name} 전달 거절`);
    }
    if (errors.length) {
      console.error(errors.map((error) => `site ${error}`).join("\n"));
      throw new Error();
    }
    return 0;
  } catch (error) {
    // 검사 자체가 실패해도 확인되지 않은 사이트를 남기지 않는다.
    down();
    throw error;
  }
}

const PROBE = `
  const { lookup } = require("node:dns");
  const { connect } = require("node:net");
  function tcp(host, port) {
    return new Promise((resolve) => {
      const socket = connect(port, host);
      socket.once("connect", () => { socket.destroy(); resolve(true); });
      socket.once("error", () => resolve(false));
    });
  }
  const dns = new Promise((resolve) => lookup("example.com", (error) => resolve(!error)));
  const probes = [dns, tcp("1.1.1.1", 443), tcp("host.docker.internal", 15533)];
  const timeout = new Promise((resolve) => setTimeout(resolve, 5000, false));
  Promise.all(probes.map((p) => Promise.race([p, timeout]))).then(([dns, publicTcp, hostTcp]) => {
    process.stdout.write(JSON.stringify({ dns, publicTcp, hostTcp }), () => process.exit(0));
  });
`;

export function isolationPasses(siteJson, edgeJson) {
  try {
    const site = JSON.parse(siteJson);
    const edge = JSON.parse(edgeJson);
    return ["dns", "publicTcp", "hostTcp"].every((key) => site?.[key] === false && edge?.[key] === true);
  } catch {
    return false;
  }
}

function siteNode(code) {
  return runDocker([...COMPOSE, "exec", "-T", "site", "node", "-e", code]);
}

function localRequest(ca, path, cookie = "", { headers = {}, body, contentType, timeout = 10_000 } = {}) {
  const fields = { ...headers };
  if (cookie) fields.Cookie = cookie;
  if (body) {
    fields["Content-Type"] = contentType;
    fields["Content-Length"] = Buffer.byteLength(body);
  }
  return new Promise((resolve, reject) => {
    const req = request(ORIGIN + path, {
      ca, family: 4, method: body ? "POST" : "GET", headers: fields, signal: AbortSignal.timeout(timeout),
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.once("error", reject);
      res.once("end", () => {
        const bytes = Buffer.concat(chunks);
        resolve({
          status: res.statusCode, location: res.headers.location, cookies: res.headers["set-cookie"] ?? [],
          contentType: res.headers["content-type"], cache: res.headers["x-nextjs-cache"],
          body: bytes, json: () => JSON.parse(bytes.toString()),
        });
      });
    });
    req.once("error", reject);
    req.end(body);
  });
}

async function login(ca, email, password, forwardedFor) {
  const csrf = await localRequest(ca, "/api/auth/csrf");
  if (csrf.status !== 200) return csrf;
  const { csrfToken } = csrf.json();
  const cookie = csrf.cookies.find((line) => line.startsWith("__Host-authjs.csrf-token="));
  if (!csrfToken || !cookie) throw new Error();
  const form = new URLSearchParams({ email, password, csrfToken, callbackUrl: ORIGIN + "/mypage" });
  const headers = { "X-Auth-Return-Redirect": "1" };
  if (forwardedFor) headers["x-forwarded-for"] = forwardedFor;
  return localRequest(ca, "/api/auth/callback/credentials", cookie.split(";")[0], {
    headers, body: form.toString(), contentType: "application/x-www-form-urlencoded",
  });
}

function sessionCookie(response) {
  if (response.status !== 200) return;
  const session = response.cookies.find((line) => /^__Secure-authjs\.session-token=[^;]+/.test(line));
  if (session && /;\s*Secure(?:;|$)/i.test(session)) return session.split(";")[0];
}

function rejectionProblem(response) {
  if (response.status !== 200) return response.status;
  if (response.cookies.some((line) => /^(?:__Secure-)?authjs\.session-token[.=]/.test(line))) return "세션 발급";
  if (new URL(response.json().url).searchParams.get("error") !== "CredentialsSignin") return "거절 사유";
}

const COUNT_ARGS = ["exec", "-T", "fake-outside", "node", "-e", `
    fetch("http://127.0.0.1:8080/__fake", { signal: AbortSignal.timeout(10000) })
      .then(async r => {
        if (!r.ok) process.exit(1);
        const { create, cancel, upload } = await r.json();
        process.stdout.write(JSON.stringify({ create, cancel, upload }));
      }).catch(() => process.exit(1));
  `];

function fakeCounts() {
  return JSON.parse(compose(COUNT_ARGS));
}

const TINY_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

async function tryOn(ca, cookie, productImage, userImage = TINY_IMAGE) {
  const start = performance.now();
  const response = await localRequest(ca, "/api/try-on", cookie, {
    body: JSON.stringify({ userImage, productImage }), contentType: "application/json", timeout: 290_000,
  });
  return { response, elapsed: performance.now() - start };
}

export async function makePhoto() {
  const raw = { width: 4900, height: 5100, channels: 1 };
  const pixels = Buffer.alloc(raw.width * raw.height);
  // 매번 같은 잡음을 넣어 압축 뒤에도 크기가 일정하게 유지되도록 한다.
  let seed = 1;
  for (let i = 0; i < pixels.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    pixels[i] = seed;
  }
  const photo = await sharp(pixels, { raw }).withMetadata({ orientation: 6 }).jpeg({ quality: 14 }).toBuffer();
  if (photo.length < 4 * 1024 * 1024 || photo.length > 5 * 1024 * 1024) throw new Error();
  return photo;
}

async function uploadPhoto(ca, cookie, photo, timeout) {
  const form = new FormData();
  form.set("image", new Blob([photo], { type: "image/jpeg" }), "photo.jpg");
  const multipart = new Response(form);
  return localRequest(ca, "/api/users/me/avatar", cookie, {
    body: Buffer.from(await multipart.arrayBuffer()), contentType: multipart.headers.get("content-type"), timeout,
  });
}

export function loginWaitMs(now) {
  const elapsed = now % LOGIN_WINDOW_MS;
  if (elapsed < 5000) return 5000 - elapsed;
  return elapsed <= 300_000 ? 0 : LOGIN_WINDOW_MS - elapsed + 5000;
}

export function sameLoginWindow(start, end) {
  return Math.floor(start / LOGIN_WINDOW_MS) === Math.floor(end / LOGIN_WINDOW_MS);
}

async function verify() {
  let item = "준비";
  function fail(reason) {
    console.error(`FAIL ${item} ${reason}`);
    return 1;
  }
  try {
    const ca = readFileSync(CERT_FILE);
    const password = /^TEST_PASSWORD=(.+)$/m.exec(readFileSync(ENV_FILE, "utf8"))?.[1];
    if (!password) return fail("먼저 up");

    item = "네트워크 격리";
    const site = siteNode(PROBE);
    const edge = runDocker(["run", "--rm", "--network", "potata-site-check_edge", NODE_IMAGE, "node", "-e", PROBE]);
    if (site.status !== 0 || edge.status !== 0) return fail("탐침 실행");
    if (!isolationPasses(site.stdout, edge.stdout)) return fail("탐침 결과");
    console.log("PASS", item);

    item = "인증서";
    const fake = siteNode(`
      fetch("https://api.replicate.com/__fake", { redirect: "manual", signal: AbortSignal.timeout(10000) })
        .then(r => process.exit(r.status === 200 && r.headers.get("x-potata-fake") === "potata-site-check" ? 0 : 1));
    `);
    if (fake.status !== 0) return fail("시험 서버 응답");
    console.log("PASS", item);

    item = "smoke";
    const smoke = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/smoke.ts", ORIGIN], {
      cwd: join(DIR, "../.."), encoding: "utf8", env: { NODE_EXTRA_CA_CERTS: CERT_FILE },
    });
    // 실패 상세에는 받은 이동 주소가 포함될 수 있다.
    if (smoke.status !== 0 || !smoke.stdout.trimEnd().endsWith("전체 7개 통과")) return fail("기본 기능");
    console.log("PASS", item, "전체 7개 통과");

    item = "/admin";
    const admin = await localRequest(ca, item);
    if (admin.status < 300 || admin.status >= 400) return fail(admin.status);
    if (!admin.location?.startsWith(ORIGIN + "/login")) return fail("Location");
    console.log("PASS", item);

    item = "로그인 공급자";
    const providers = await localRequest(ca, "/api/auth/providers");
    if (providers.status !== 200) return fail(providers.status);
    const list = Object.values(providers.json());
    if (!list.length || !list.every((p) => p.callbackUrl?.startsWith(ORIGIN + "/"))) return fail("callbackUrl");
    console.log("PASS", item);

    for (const [route, page] of [["benefits", "benefits"], ["payment-reviews", "payments"]]) {
      item = `${route} 재인증`;
      const res = await localRequest(ca, `/api/admin/${route}/reauth/google/complete`);
      if (res.status !== 307) return fail(res.status);
      if (res.location !== `/admin/${page}?stepUp=failed`) return fail("Location");
      console.log("PASS", item);
    }

    item = "회원 로그인";
    const email = "member1@potata-check.invalid";
    const signedIn = await login(ca, email, password);
    if (signedIn.status !== 200) return fail(signedIn.status);
    const cookie = sessionCookie(signedIn);
    if (!cookie) return fail("Secure");
    const account = await localRequest(ca, "/api/auth/session", cookie);
    if (account.status !== 200) return fail(account.status);
    if (account.json()?.user?.email !== email) return fail("이메일 불일치");
    console.log("PASS", item);

    item = "/mypage";
    const mypage = await localRequest(ca, item, cookie);
    if (mypage.status !== 200) return fail(mypage.status);
    console.log("PASS", item);

    item = "틀린 비밀번호 거절";
    const problem = rejectionProblem(await login(ca, email, "!" + password));
    if (problem) return fail(problem);
    console.log("PASS", item);

    item = "AI 피팅";
    const member2 = sessionCookie(await login(ca, "member2@potata-check.invalid", password));
    if (!member2) return fail("회원 2 로그인");
    const beforeFit = fakeCounts();
    console.log("AI 피팅 결과(260초)와 시간 초과 취소(270초)를 함께 기다립니다.");
    const [slow, never] = await Promise.allSettled([
      tryOn(ca, cookie, SLOW_IMAGE), tryOn(ca, member2, NEVER_IMAGE),
    ]);
    if (slow.status !== "fulfilled" || never.status !== "fulfilled") return fail("요청 오류");
    const afterFit = fakeCounts();
    if (slow.value.elapsed < 260_000 || slow.value.response.status !== 200 ||
        !slow.value.response.json().output?.startsWith("https://")) return fail("260초 결과");
    if (never.value.elapsed < 270_000 || never.value.response.status !== 504 ||
        never.value.response.json().code !== "TRY_ON_TIMEOUT") return fail("270초 시간 초과");
    if (afterFit.create - beforeFit.create !== 2 || afterFit.cancel - beforeFit.cancel !== 1) return fail("생성·취소 횟수");
    console.log("PASS", item);

    item = "사진";
    const member3 = sessionCookie(await login(ca, "member3@potata-check.invalid", password));
    if (!member3) return fail("회원 3 로그인");
    const photo = await makePhoto();
    const beforeUpload = fakeCounts();
    const uploaded = await uploadPhoto(ca, member3, photo);
    if (uploaded.status !== 200) return fail(uploaded.status);
    if (fakeCounts().upload - beforeUpload.upload !== 1) return fail("저장 횟수");
    const banner = await localRequest(ca, "/_next/image?url=%2Fhome-banner.jpg&w=640&q=75");
    if (banner.status !== 200 || !banner.contentType?.startsWith("image/")) return fail("로컬 사진 변환");
    console.log("PASS", item);

    item = "로그인 횟수 제한";
    const wait = loginWaitMs(Date.now());
    if (wait) {
      console.log(`로그인 횟수 제한을 같은 10분 구간에서 확인하기 위해 ${Math.ceil(wait / 1000)}초 기다립니다.`);
      await sleep(wait);
    }
    const start = Date.now();
    const member4 = "member4@potata-check.invalid";
    if (!sessionCookie(await login(ca, member4, password))) return fail("대조 로그인");
    for (let i = 1; i <= 50; i++) {
      const denied = await login(ca, `missing${i}@potata-check.invalid`, "!" + password, `203.0.113.${i}`);
      const reason = rejectionProblem(denied);
      if (reason) return fail(`${i}번째 ${reason}`);
    }
    const blocked = await login(ca, member4, password, "203.0.113.51");
    if (!sameLoginWindow(start, Date.now())) return fail("10분 구간 변경");
    const reason = rejectionProblem(blocked);
    if (reason) return fail(reason);
    console.log("PASS", item);

    item = "DB 끊김";
    const koreanCookie = cookie + "; potata-language=ko";
    const notice = "로그인 상태를 잠시 확인하지 못했습니다";
    const online = await localRequest(ca, "/mypage", koreanCookie);
    if (online.status !== 200 || online.body.includes(notice)) return fail("중단 전 회원 화면");
    console.log("시험 DB를 멈추고 /mypage 안내 화면을 기다립니다.");
    compose(["stop", "db"]);
    const offline = await localRequest(ca, "/mypage", koreanCookie, { timeout: 30_000 });
    if (offline.status !== 200 || !offline.body.includes(notice)) return fail("중단 후 안내 화면");
    console.log("PASS", item);
    return 0;
  } catch {
    return fail(item === "준비" ? "먼저 up" : "요청 또는 응답 오류");
  }
}

const MB = 1024 * 1024;
const MISSING = "미수집";
const MEASURE = [...COMPOSE, "-f", "docker-compose.measure.yml"];
const execAsync = promisify(execFile);

async function measureDocker(args, limit) {
  const env = dockerEnv();
  if (limit !== undefined) env.SITE_MEMORY = limit + "m";
  const command = execAsync("docker", args, { cwd: DIR, env, timeout: 60_000 });
  command.child.stdin?.end();
  const { stdout } = await command;
  return stdout.trim();
}

async function siteState() {
  const id = await measureDocker([...COMPOSE, "ps", "-a", "-q", "site"]);
  if (!id) throw new Error();
  const format = "{{.Id}} {{.State.StartedAt}} {{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}";
  const state = await measureDocker(["inspect", "--format", format, id]);
  const [fullId, started, running, oomKilled, exit] = state.split(" ");
  return { id: fullId, started, running: running === "true", oomKilled: oomKilled === "true", exit };
}

export function evaluateMeasurement({
  limit, samples, connections, idle, before, after, failures, overlap,
  problem = "", problems = new Set(problem ? [problem] : []),
}) {
  const max = (values) => values.length ? Math.max(...values) : MISSING;
  const memory = (field) => {
    const values = samples.map((s) => s[field]).filter(Number.isFinite);
    return values.length ? Math.ceil(max(values) / MB) : MISSING;
  };
  const oom = max(samples.map((s) => s.oom));
  const gap = max(samples.slice(1).map((s, i) => s.time - samples[i].time));
  const db = max(connections);
  const values = { anon: memory("anon"), peak: memory("peak"), oom, gap, db };
  const killed = oom >= 1 || after?.oomKilled;
  // OOM으로 site 표본은 끊겨도 DB와 상한 검사는 유효해야 한다.
  const reasons = [...problems].filter((p) => !killed || p !== "site 표본 중단");
  if (db === MISSING) reasons.push("DB 연결 미수집");
  else if (db > 2) reasons.push("DB 연결 2개 초과");
  if (!Number.isFinite(idle)) reasons.push("쉰 뒤 DB 연결 미수집");
  else if (idle !== 0) reasons.push("쉰 뒤 DB 연결 잔존");
  if (!before || !after) {
    reasons.push("사이트 상태 미수집");
  } else {
    if (before.id !== after.id) reasons.push("사이트 교체");
    else if (before.started !== after.started) reasons.push("사이트 재시작");
    if (!before.running) reasons.push("측정 시작 전 사이트 정지");
    else if (!killed && !after.running) reasons.push("사이트 중단");
  }
  if (killed) {
    if (reasons.length) return { ...values, verdict: "무효", code: 1, reason: ["OOM", ...reasons].join(", ") };
    return { ...values, verdict: "OOM", code: limit === 1024 ? 0 : 1, reason: "" };
  }
  if (failures) reasons.push("요청 실패");
  if (!overlap) reasons.push("피팅 겹침 실패");
  if (samples.length < 10 || gap > 2000) reasons.push("표본 부족·간격 초과");
  return { ...values, verdict: reasons.length ? "무효" : "정상", code: reasons.length ? 1 : 0, reason: reasons.join(", ") };
}

const MEMORY_SCRIPT = `
  cd /sys/fs/cgroup || exit 1
  read -r limit < memory.max || exit 1
  while read -r _; do
    set -- $(grep '^anon ' memory.stat) $(grep '^oom_kill ' memory.events)
    [ "$#" = 4 ] || exit 1
    peak=-
    if [ -r memory.peak ]; then read -r peak < memory.peak || exit 1; fi
    echo "$limit $2 $4 $peak"
  done
`;
const DB_SCRIPT = `
  while read -r _; do
    psql -XAt -U potata -d potata -c "SELECT count(*) FROM pg_stat_activity
      WHERE datname = 'potata' AND client_addr <> '127.0.0.1'" </dev/null || exit 1
  done
`;

function sampleProcess(service, script, interval, receive, row) {
  const child = spawn("docker", [...COMPOSE, "exec", "-T", service, "sh", "-c", script], {
    cwd: DIR, env: dockerEnv(), stdio: ["pipe", "pipe", "ignore"],
  });
  const fail = () => row.problems.add(service === "db" ? "DB 표본 중단" : "site 표본 중단");
  let sent = 0;
  let received = 0;
  let stopping = false;
  const tick = () => {
    if (child.stdin.writable) {
      child.stdin.write("\n");
      sent++;
    } else fail();
  };
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    received++;
    if (!receive(line, stopping && received === sent)) fail();
  });
  lines.on("error", fail);
  child.on("error", fail);
  child.stdin.on("error", fail);
  const timer = setInterval(tick, interval);
  const closed = new Promise((resolve) => child.once("close", (code) => {
    clearInterval(timer);
    if (!stopping || code !== 0 || received !== sent) fail();
    resolve();
  }));
  tick();
  return async () => {
    stopping = true;
    clearInterval(timer);
    tick();
    child.stdin.end();
    const timeout = setTimeout(() => child.kill(), 5000);
    await closed;
    clearTimeout(timeout);
  };
}

async function waitForSite(ca, row, deadline) {
  while (performance.now() < deadline && !row.problems.size) {
    const timeout = Math.max(1, Math.min(3000, Math.floor(deadline - performance.now())));
    const health = await localRequest(ca, "/api/health", "", { timeout }).catch(() => null);
    if (health?.status === 200 && row.samples.length && row.connections.length && performance.now() <= deadline) return;
    await sleep(300);
  }
  if (!row.problems.size) row.problems.add("사이트 준비 실패");
}

async function runLoad(row, { ca, cookies, photo, userImage }) {
  async function send(request, check) {
    row.total++;
    try {
      const response = await request;
      const reason = response.status !== 200 ? response.status : check?.(response);
      if (!reason) return;
      row.errors.add(reason);
    } catch (error) {
      row.errors.add(error.name === "AbortError" ? "시간 초과" : "요청 오류");
    }
    row.failures++;
  }
  async function uploads() {
    for (let i = 0; i < 3; i++) {
      await Promise.all(cookies.map((cookie) => send(uploadPhoto(ca, cookie, photo, 60_000))));
    }
  }
  function images() {
    return Promise.all([640, 750, 828, 1080, 1200, 1920, 2048, 3840].map((width) =>
      send(localRequest(ca, `/_next/image?url=%2Fhome-banner.jpg&w=${width}&q=75`, "", { timeout: 60_000 }),
        (r) => !r.contentType?.startsWith("image/") ? "사진 형식" : r.cache !== "MISS" && "캐시 MISS 불일치")));
  }
  if (row.scenario === 1) return sleep(60_000);
  if (row.scenario === 2) {
    const paths = ["/", "/shop", "/product/1"];
    let next = 0;
    return Promise.all(Array.from({ length: 20 }, async () => {
      while (next < 300) await send(localRequest(ca, paths[next++ % paths.length]));
    }));
  }
  if (row.scenario === 3) return uploads();
  if (row.scenario === 4) return images();

  row.overlap = false;
  const creates = async () => JSON.parse(await measureDocker([...COMPOSE, ...COUNT_ARGS])).create;
  const baseline = await creates();
  let finished = 0;
  const fittings = cookies.map((cookie) => send(
    tryOn(ca, cookie, SLOW_IMAGE, userImage).then(({ response }) => response),
    (r) => !r.json().output?.startsWith("https://") && "피팅 결과",
  ).finally(() => { finished++; }));
  try {
    const deadline = performance.now() + 60_000;
    while (!finished && performance.now() < deadline) {
      if (await creates() - baseline === 4) {
        await Promise.all([uploads(), images()]);
        row.overlap = finished === 0;
        break;
      }
      await sleep(500);
    }
  } finally {
    await Promise.all(fittings);
  }
}

async function measureScenario(scenario, limit, inputs) {
  const row = {
    scenario, limit, samples: [], connections: [], total: 0, failures: 0, errors: new Set(),
    overlap: true, problems: new Set(),
  };
  const stops = [];
  let lastDb;
  let rested = false;
  try {
    await measureDocker([...MEASURE, "up", "-d", "--no-deps", "--no-build", "--force-recreate", "site"], limit);
    const deadline = performance.now() + 60_000;
    stops.push(sampleProcess("site", MEMORY_SCRIPT, 200, (line) => {
      if (!/^\d+ \d+ \d+ (?:\d+|-)$/.test(line)) return false;
      const [max, anon, oom, peak] = line.split(" ").map(Number);
      if (max !== limit * MB) row.problems.add("메모리 상한 불일치");
      row.samples.push({ time: performance.now(), anon, peak, oom });
      return true;
    }, row));
    stops.push(sampleProcess("db", DB_SCRIPT, 500, (line, final) => {
      if (!/^\d+$/.test(line)) return false;
      const now = performance.now();
      if (now - lastDb > 2000) row.problems.add("DB 표본 간격 초과");
      lastDb = now;
      row.connections.push(Number(line));
      // 대기 전에 보낸 질의의 응답이 늦게 올 수 있어 마지막 질의만 쓴다.
      if (rested && final) row.idle = Number(line);
      return true;
    }, row));
    row.before = await siteState();
    await waitForSite(inputs.ca, row, deadline);
    if (!row.problems.size && row.before.running) {
      try {
        await runLoad(row, inputs);
      } finally {
        await sleep(10_000);
        rested = true;
      }
    }
  } catch {
    row.problems.add("측정 오류");
  } finally {
    await Promise.all(stops.map((stop) => stop()));
    if (stops.length) row.after = await siteState().catch(() => undefined);
  }
  return row;
}

async function measure(step) {
  step("시험 묶음 새로 만들기");
  down();
  if (await up(false, step)) return 1;
  step("측정 설정 검사");
  for (const limit of [1536, 1024]) {
    const config = JSON.parse(await measureDocker([...MEASURE, "config", "--format", "json"], limit));
    if (composeProblems(config).length || config.services.site.healthcheck?.disable !== true) throw new Error();
  }
  step("회원 로그인과 사진 준비");
  const ca = readFileSync(CERT_FILE);
  const password = /^TEST_PASSWORD=(.+)$/m.exec(readFileSync(ENV_FILE, "utf8"))?.[1];
  if (!password) throw new Error();
  const cookies = [];
  for (let i = 1; i <= 4; i++) {
    const cookie = sessionCookie(await login(ca, `member${i}@potata-check.invalid`, password));
    if (!cookie) throw new Error();
    cookies.push(cookie);
  }
  const photo = await makePhoto();
  const resized = await sharp(photo).resize(2280).jpeg().toBuffer();
  const userImage = "data:image/jpeg;base64," + resized.toString("base64");
  if (userImage.length < 2.8 * MB || userImage.length > 3 * MB) throw new Error();
  const names = ["① 쉼", "② 페이지", "③ 사진 올리기", "④ 사진 변환", "⑤ 동시 실행"];
  const table = [];
  let code = 0;
  for (const [scenario, limit] of [[1, 1536], [2, 1536], [3, 1536], [4, 1536], [5, 1536], [5, 1024]]) {
    const name = names[scenario - 1];
    step(`${name} ${limit}MB`);
    const row = await measureScenario(scenario, limit, { ca, cookies, photo, userImage });
    const result = evaluateMeasurement(row);
    code = Math.max(code, result.code);
    const reasons = [...row.errors];
    if (result.reason) reasons.unshift(result.reason);
    if (result.verdict === "OOM") {
      reasons.push(`실패 ${row.failures}건`, `site 종료 ${row.after?.exit ?? MISSING}`, `판정 코드 ${result.code}`);
    }
    const gap = result.gap === MISSING ? MISSING : Math.ceil(result.gap) + "ms";
    table.push({
      상황: name, "상한 MB": limit, "anon 최대 MB": result.anon, "memory.peak MB": result.peak,
      oom_kill: result.oom, "연결 최대": result.db, "쉰 뒤 연결": row.idle ?? MISSING,
      "요청 성공/전체": `${row.total - row.failures}/${row.total}`,
      "표본 수(최대 간격)": `${row.samples.length} (${gap})`,
      "판정(이유)": result.verdict + (reasons.length ? ` (${reasons.join(", ")})` : ""),
    });
  }
  console.table(table);
  console.log("memory.peak에는 파일 cache가 들어 있습니다.");
  console.log("0.2초 사이의 짧은 솟음은 놓칠 수 있고 memory.peak이 그 위쪽 한계입니다.");
  console.log("site의 healthcheck를 끄고 쟀습니다.");
  console.log("④의 사진은 약 100만 화소로, 큰 상품 사진의 값이 아닙니다.");
  return code;
}

async function main([command, ...args]) {
  if (command === "verify" && !args.length) return verify();
  let stage;
  function step(name) {
    stage = name;
    console.log(name);
  }
  try {
    if (command === "measure" && !args.length) return await measure(step);
    if (command === "up" && (!args.length || (args.length === 1 && args[0] === "--bad-address"))) {
      return await up(args.length === 1, step);
    }
    if (command === "down" && !args.length) {
      step("묶음 끄기");
      down();
      return 0;
    }
    console.error("사용법: node deploy/site/check.mjs up [--bad-address] | verify | measure | down");
    return 1;
  } catch {
    console.error(`${stage} 실패. down을 실행하세요.`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
