import sharp from "sharp";
import { expect, it } from "vitest";
import {
  addressProblems, composeProblems, evaluateMeasurement, isolationPasses, loginWaitMs, makePhoto, sameLoginWindow,
} from "./check.mjs";

it("시험용 주소와 일반 설정을 허용한다", () => {
  expect(addressProblems({
    DATABASE_URL: "postgresql://potata:ab@db:5432/potata",
    SUPABASE_URL: "http://fake-outside:8080",
    NEXTAUTH_URL: "https://localhost:15533",
    AUTH_TRUST_HOST: "true",
    OTHER_HOST: "false",
    EMPTY_URL: "",
    ADMIN_EMAILS: "admin@potata-check.invalid, member1@potata-check.invalid",
    NODE_EXTRA_CA_CERTS: "/caddy-root.pem",
    PATH: "/usr/local/bin:/usr/bin:/bin",
    NODE_VERSION: "22.21.1",
    HOST: "db",
    DSN: "host=db port=5432",
    ENDPOINT: "db:5432, //fake-outside:8080, u:p@localhost",
  })).toEqual([]);
});

it.each([
  "db.example.invalid:5432", "host=evil.test port=5432", "hostaddr=outside", "Server = 'outside'",
  "postgresql://a:b@db/x?host=evil.test", "postgresql://db/x?hostaddr=db",
  "postgresql://db/x?%68ost=outside", "u:p@evil.test", "u:p@outside", "10.0.0.5",
  "https://localhost.evil.test", "see https://evil.test", "http://db https://outside",
  "https://localhost/?next=https://outside", "https://", "foo://[broken", "db.example.com",
  "db:5432,cache:6379", "[::1]:5432", "//outside", "api.replicate.com",
])("이름과 무관하게 허용하지 않은 주소를 거절한다 (%#)", (value) => {
  expect(addressProblems({ NOTE: value })).toEqual(["NOTE 주소 거절"]);
});

it.each(["URL", "URI", "HOST", "ENDPOINT", "DSN"])("%s 설정의 낯선 이름을 거절한다", (suffix) => {
  expect(addressProblems({ [`REDIS_${suffix}`]: "cache" })).toHaveLength(1);
});

it("가짜 서버로 연결되는 별명도 환경값으로는 허용하지 않는다", () => {
  expect(addressProblems({ REPLICATE_URL: "https://api.replicate.com" })).toHaveLength(1);
});

function config() {
  return {
    networks: { inside: { internal: true }, edge: {} },
    services: {
      caddy: {
        networks: { inside: { aliases: ["api.replicate.com"] }, edge: {} },
        ports: [{ mode: "ingress", host_ip: "127.0.0.1", published: "15533", target: 15533, protocol: "tcp" }],
      },
      migrate: {
        networks: { inside: {} },
        environment: { DIRECT_URL: "postgresql://db/potata" },
        build: { args: { NEXT_PUBLIC_BASE_URL: "https://localhost:15533" } },
      },
      site: { networks: { inside: {} } },
    },
  };
}

it("caddy만 외부 망에 붙고 지정된 포트와 별명만 쓴다", () => {
  expect(composeProblems(config())).toEqual([]);
});

it("migrate에만 있는 주소와 build 인자도 검사하고 값은 숨긴다", () => {
  const data = config();
  data.services.migrate.environment.DIRECT_URL = "postgresql://potata:ab@db.example.invalid:5432/potata";
  data.services.migrate.build.args.NEXT_PUBLIC_BASE_URL = "https://outside";
  expect(composeProblems(data)).toEqual(["migrate DIRECT_URL 주소 거절", "migrate NEXT_PUBLIC_BASE_URL 주소 거절"]);
});

it.each([
  { networks: { inside: { aliases: ["api.replicate.com"] } } },
  { networks: { inside: {}, edge: {} } },
  { networks: { inside: {}, other: {} } },
  { ports: config().services.caddy.ports },
  { extra_hosts: ["outside:10.0.0.5"] },
  { network_mode: "host" },
  { environment: { TEST_PASSWORD: "" } },
])("site에 추가한 연결이나 시험 비밀번호를 거절한다 (%#)", (change) => {
  const data = config();
  Object.assign(data.services.site, change);
  expect(composeProblems(data)).not.toHaveLength(0);
});

it("모든 주소에 열린 포트, 누락된 별명, 격리가 풀린 망을 각각 거절한다", () => {
  const data = config();
  data.services.caddy.ports[0].host_ip = "0.0.0.0";
  data.services.caddy.networks.inside.aliases = [];
  data.networks.inside.internal = false;
  expect(composeProblems(data)).toHaveLength(3);
});

const blocked = { dns: false, publicTcp: false, hostTcp: false };
const open = { dns: true, publicTcp: true, hostTcp: true };
const site = JSON.stringify(blocked);
const edge = JSON.stringify(open);

it("site에서 모두 막히고 대조 환경에서 모두 연결되면 통과한다", () => {
  expect(isolationPasses(site, edge)).toBe(true);
});

it.each(["dns", "publicTcp", "hostTcp"])("%s 하나만 열리거나 대조 환경에서 막혀도 실패한다", (key) => {
  expect(isolationPasses(JSON.stringify({ ...blocked, [key]: true }), edge)).toBe(false);
  expect(isolationPasses(site, JSON.stringify({ ...open, [key]: false }))).toBe(false);
});

it.each([
  "", "{", "null", "{}",
  JSON.stringify({ dns: false, publicTcp: false }), JSON.stringify({ dns: true, publicTcp: true }),
  JSON.stringify({ ...blocked, dns: 0 }), JSON.stringify({ ...open, dns: 1 }),
])("누락되거나 잘못된 탐침 결과는 실패한다 (%#)", (invalid) => {
  expect(isolationPasses(invalid, edge)).toBe(false);
  expect(isolationPasses(site, invalid)).toBe(false);
});

it.each([
  [1_000, 4_000], [5_000, 0], [299_000, 0], [300_000, 0],
  [300_001, 304_999], [301_000, 304_000], [599_000, 6_000], [600_000, 5_000],
])("로그인 구간 시작 후 %i ms에 필요한 대기 시간을 계산한다", (elapsed, wait) => {
  expect(loginWaitMs(600_000 + elapsed)).toBe(wait);
});

it("로그인 확인 도중 10분 경계를 넘으면 같은 구간이 아니다", () => {
  expect(sameLoginWindow(605_000, 1_199_999)).toBe(true);
  expect(sameLoginWindow(1_199_999, 1_200_000)).toBe(false);
});

it("시험 사진은 4~5MB이고 방향 정보가 6인 4,900×5,100 JPEG다", async () => {
  const photo = await makePhoto();
  expect(photo.length).toBeGreaterThanOrEqual(4 * 1024 * 1024);
  expect(photo.length).toBeLessThanOrEqual(5 * 1024 * 1024);
  expect(await sharp(photo).metadata()).toMatchObject({
    format: "jpeg", width: 4900, height: 5100, orientation: 6,
  });
});

const siteState = { id: "site", started: "start", running: true, oomKilled: false, exit: 0 };
const samples = Array.from({ length: 10 }, (_, i) => ({
  time: i * 2000, anon: i * 1024 ** 2, peak: 12 * 1024 ** 2, oom: 0,
}));
const measurement = {
  limit: 1536, before: siteState, after: siteState, samples, connections: [1, 2, 0],
  idle: 0, failures: 0, overlap: true, problem: "",
};

it("표본 10개, 최대 간격 2초, 최대 연결 2개까지 정상이다", () => {
  expect(evaluateMeasurement(measurement)).toMatchObject({
    verdict: "정상", code: 0, anon: 9, peak: 12, db: 2, gap: 2000, oom: 0,
  });
});

it.each([[1024, 0], [1536, 1]])("%iMB에서 요청 실패가 있어도 OOM을 우선한다", (limit, code) => {
  expect(evaluateMeasurement({
    ...measurement, limit, failures: 4, samples: [...samples, { ...samples[9], oom: 1 }],
  })).toMatchObject({ verdict: "OOM", code, oom: 1, anon: 9 });
});

it("표본이 끊겨도 Docker가 기록한 OOM을 반영한다", () => {
  const after = { ...siteState, running: false, oomKilled: true, exit: 137 };
  expect(evaluateMeasurement({ ...measurement, samples: [], after })).toMatchObject({
    verdict: "OOM", code: 1, anon: "미수집", peak: "미수집", oom: "미수집",
  });
});

const stopped = { ...siteState, running: false, oomKilled: true, exit: 137 };
const interrupted = {
  ...measurement, limit: 1024, after: stopped, samples: [], failures: 4, overlap: false,
  problems: new Set(["site 표본 중단"]),
};

it.each([[1024, 0], [1536, 1]])("%iMB에서 OOM으로 사이트만 중단되면 종료 코드는 %i다", (limit, code) => {
  expect(evaluateMeasurement({ ...interrupted, limit })).toMatchObject({ verdict: "OOM", code });
});

it.each([
  ["메모리 상한 불일치", { problems: new Set(["메모리 상한 불일치", "site 표본 중단"]) }],
  ["DB 연결 미수집", { connections: [] }],
  ["DB 연결 2개 초과", { connections: [3, 0] }],
  ["쉰 뒤 DB 연결 미수집", { idle: undefined }],
  ["쉰 뒤 DB 연결 잔존", { idle: 1 }],
  ["DB 표본 중단", { problems: new Set(["site 표본 중단", "DB 표본 중단"]) }],
  ["DB 표본 간격 초과", { problems: new Set(["site 표본 중단", "DB 표본 간격 초과"]) }],
  ["사이트 교체", { after: { ...stopped, id: "other" } }],
] as const)("OOM과 함께 발생한 위반을 무효로 판정한다 (%s)", (reason, change) => {
  const result = evaluateMeasurement({ ...interrupted, ...change });
  expect(result).toMatchObject({ verdict: "무효", code: 1 });
  expect(result.reason).toContain("OOM");
  expect(result.reason).toContain(reason);
});

it.each([
  ["시작 상태 누락", { before: undefined }, "사이트 상태 미수집"],
  ["종료 상태 누락", { after: undefined }, "사이트 상태 미수집"],
  ["재시작", { after: { ...siteState, started: "later" } }, "사이트 재시작"],
  ["시작 전 정지", { before: { ...siteState, running: false } }, "측정 시작 전 사이트 정지"],
] as const)("oom_kill 표본이 있어도 %s이면 무효다", (_, change, reason) => {
  const result = evaluateMeasurement({
    ...measurement, limit: 1024, samples: [...samples, { ...samples[9], oom: 1 }], ...change,
  });
  expect(result).toMatchObject({ verdict: "무효", code: 1, reason: `OOM, ${reason}` });
});

it("oom_kill 표본과 함께 기록된 상한과 DB 위반을 모두 남긴다", () => {
  const result = evaluateMeasurement({
    ...measurement, limit: 1024, samples: [{ ...samples[0], oom: 1 }],
    problems: new Set(["DB 표본 중단", "site 표본 중단", "메모리 상한 불일치"]),
  });
  expect(result).toMatchObject({ verdict: "무효", code: 1 });
  for (const reason of ["OOM", "DB 표본 중단", "메모리 상한 불일치"]) expect(result.reason).toContain(reason);
});

it.each([
  ["요청 실패", { failures: 1 }],
  ["다른 사이트", { after: { ...siteState, id: "other" } }],
  ["재시작", { after: { ...siteState, started: "later" } }],
  ["강제 종료", { after: { ...siteState, running: false, exit: 137 } }],
  ["표본 9개", { samples: samples.slice(1) }],
  ["간격 2.1초", { samples: [{ ...samples[0], time: -100 }, ...samples.slice(1)] }],
  ["연결 3개", { connections: [3, 0] }],
  ["쉰 뒤 연결 1개", { idle: 1 }],
  ["피팅 겹침 실패", { overlap: false }],
  ["표본 읽기 중단", { problem: "site 표본 중단" }],
] as const)("%s이면 낮은 상한에서도 무효다", (_, change) => {
  expect(evaluateMeasurement({ ...measurement, limit: 1024, ...change })).toMatchObject({ verdict: "무효", code: 1 });
});

it("표본이 비었으면 메모리와 연결 수를 0으로 표시하지 않는다", () => {
  expect(evaluateMeasurement({ ...measurement, samples: [], connections: [] })).toMatchObject({
    verdict: "무효", code: 1, anon: "미수집", peak: "미수집", db: "미수집",
  });
});
