// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanWithdrawnPhotos } from "./withdrawal-photos";
import { retryWithdrawalPhotos, withdrawalPhotoTarget } from "./withdrawal-replay";

const mocks = vi.hoisted(() => ({ event: vi.fn(), events: vi.fn(), user: vi.fn(), count: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  userConsent: { findFirst: mocks.event, findMany: mocks.events }, user: { findUnique: mocks.user, count: mocks.count },
} }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));

const files = new Map<string, Set<string>>();
const requests = vi.fn<typeof fetch>();
const removed: string[][] = [];
let failAt = 0;
let late = false;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://storage.test/");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_test");
  vi.stubEnv("SUPABASE_PROFILE_BUCKET", "profiles");
  mocks.event.mockResolvedValue({ id: "withdrawn" });
  files.clear();
  removed.length = failAt = 0;
  late = false;
  for (const bucket of ["ootd-images", "review-images", "profiles"]) {
    files.set(bucket, new Set(["abc/one", "abcd/other"]));
  }
  vi.stubGlobal("fetch", requests);
  requests.mockImplementation(async (url, init) => {
    const bucket = String(url).split("/").at(-1)!;
    const paths = files.get(bucket)!;
    const body = JSON.parse(String(init?.body));
    if (init?.method === "DELETE") {
      removed.push(body.prefixes);
      if (failAt === removed.length) return new Response("private-body", { status: 500 });
      for (const path of body.prefixes) paths.delete(path);
      if (late) paths.add("abc/late");
      return Response.json([]);
    }
    const { prefix, offset, limit } = body;
    return Response.json([...paths].sort().filter(p => p.startsWith(prefix))
      .slice(offset, offset + limit).map(path => ({ name: path.slice(prefix.length), id: "file" })));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("복원 후 탈퇴 사진 재처리", () => {
  const event = { userId: "abc", occurredAt: "2026-02-03T04:05:06.789Z" };

  it("DB와 파일을 중복 없이 합치고 복원본에 없는 회원의 사진까지 지운다", async () => {
    const dbEvent = { userId: "other", occurredAt: new Date(event.occurredAt) };
    mocks.events.mockResolvedValue([dbEvent]);
    mocks.user.mockResolvedValue(null);
    const events = [event, { ...event, userId: "other" }];
    mocks.count.mockResolvedValue(0);
    expect(await retryWithdrawalPhotos(false, events)).toEqual({ total: 2, pending: 0, withdrawn: 1, missing: 1, active: 0 });
    expect(requests).not.toHaveBeenCalled();
    expect(await retryWithdrawalPhotos(true, events)).toEqual({ total: 2, pending: 0 });
    expect(mocks.user).toHaveBeenCalledExactlyOnceWith({ where: { id: "abc" }, select: { id: true } });
    expect(mocks.event).toHaveBeenCalledTimes(1);
    for (const remaining of files.values()) expect([...remaining]).toEqual(["abcd/other"]);
  });

  it("파일에만 있고 회원 행이 남았거나 조회에 실패하면 사진에 접근하지 않는다", async () => {
    mocks.events.mockResolvedValue([]);
    mocks.user.mockResolvedValueOnce({ id: "abc" }).mockRejectedValueOnce(new Error("DB"));
    for (let i = 0; i < 2; i++) {
      expect(await retryWithdrawalPhotos(true, [event])).toEqual({ total: 1, pending: 1 });
    }
    expect(requests).not.toHaveBeenCalled();
  });

  it("파일에 중복 사건이 있으면 DB 조회 전 거절한다", async () => {
    await expect(retryWithdrawalPhotos(true, [event, event])).rejects.toThrow("중복");
    expect(mocks.events).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();
  });

  it("저장소 주소에서 호스트만 표시하고 세 버킷과 함께 출력한다", () => {
    vi.stubEnv("SUPABASE_URL", "https://user:secret@storage.test:8443/path?key=hidden");
    expect(withdrawalPhotoTarget()).toBe("사진 저장소 호스트 storage.test:8443 / 버킷 ootd-images, review-images, profiles");
  });

  it("미리보기에서 DB 탈퇴자와 파일에만 있는 두 부류를 구분한다", async () => {
    mocks.events.mockResolvedValue([{ userId: "abc", occurredAt: new Date(event.occurredAt) }]);
    mocks.count.mockResolvedValue(1);
    const events = ["abc", "missing", "active", "missing2"].map(userId => ({ ...event, userId }));
    expect(await retryWithdrawalPhotos(false, events)).toEqual({ total: 4, pending: 0, withdrawn: 1, missing: 2, active: 1 });
    expect(mocks.count).toHaveBeenCalledExactlyOnceWith({ where: { id: { in: ["missing", "active", "missing2"] } } });
    expect(requests).not.toHaveBeenCalled();
  });

  it.each([false, true])("사진 설정이 빠지면 누락한 이름만 알리고 조회 전 중단한다 (실행 %s)", async apply => {
    vi.stubEnv("SUPABASE_PROFILE_BUCKET", "  ");
    vi.stubEnv("SUPABASE_URL", undefined);
    await expect(retryWithdrawalPhotos(apply)).rejects.toThrow(/SUPABASE_URL, SUPABASE_PROFILE_BUCKET$/);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
    await expect(retryWithdrawalPhotos(apply)).rejects.toThrow(/SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_PROFILE_BUCKET$/);
    expect(mocks.events).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();
  });
});

describe("탈퇴 사진 정리", () => {
  it("모든 페이지를 모은 뒤 100개씩 지우고 비슷한 회원의 파일은 남긴다", async () => {
    const paths = files.get("ootd-images")!;
    for (let i = 0; i < 200; i++) paths.add(`abc/file-${i}`);
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: true });
    expect(mocks.event).toHaveBeenCalledExactlyOnceWith({
      where: { userId: "abc", source: "ACCOUNT_WITHDRAWAL" }, select: { id: true },
    });
    for (const remaining of files.values()) expect([...remaining]).toEqual(["abcd/other"]);
    const calls = requests.mock.calls.filter(([url]) => String(url).endsWith("/ootd-images"));
    expect(calls.map(([, init]) => init?.method)).toEqual(["POST", "POST", "POST", "DELETE", "DELETE", "DELETE", "POST"]);
    expect(calls.filter(([, init]) => init?.method === "DELETE")
      .map(([, init]) => JSON.parse(String(init?.body)).prefixes.length)).toEqual([100, 100, 1]);
    for (const [index, offset] of [[0, 0], [1, 100], [2, 200], [6, 0]]) {
      const [url, init] = calls[index];
      expect(url).toBe("https://storage.test/storage/v1/object/list/ootd-images");
      expect(JSON.parse(String(init?.body))).toEqual({ prefix: "abc/", limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    }
    for (const [, init] of requests.mock.calls) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.headers).toEqual({ apikey: "sb_test", "Content-Type": "application/json" });
    }
  });

  it("중간 삭제 실패 뒤 다른 버킷을 마치고 다시 돌리면 잔여 파일만 지운다", async () => {
    failAt = 2;
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: false });
    expect(removed).toHaveLength(3);
    expect([...files.values()].filter(paths => paths.has("abc/one"))).toHaveLength(1);
    expect(JSON.stringify(mocks.log.mock.calls)).not.toMatch(/private-body|abc|storage.test/);
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: true });
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: true });
    expect(removed).toHaveLength(4);
  });

  it("삭제 뒤 늦게 올라온 파일은 미정리로 알린다", async () => {
    late = true;
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: false });
    late = false;
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: true });
  });

  it("목록 조회가 실패한 버킷은 지우지 않는다", async () => {
    requests.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: false });
    expect(files.get("ootd-images")!.has("abc/one")).toBe(true);
    expect(removed).toHaveLength(2);
  });

  it.each(["", " ", "a/b"])("잘못된 회원 경로 %s는 조회하지 않는다", async id => {
    expect(await cleanWithdrawnPhotos(id)).toEqual({ ok: false });
    expect(mocks.event).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();
  });

  it("살아 있는 회원과 탈퇴가 확인되지 않은 회원의 사진은 조회하지 않는다", async () => {
    mocks.event.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("DB"));
    for (let i = 0; i < 2; i++) expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: false });
    expect(mocks.user).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();
  });

  it.each(["", "../other", "a/b", "a..b"])("목록에 이상한 이름 %s가 있으면 같은 버킷의 정상 파일도 보존한다", async name => {
    files.get("review-images")!.add("abc/" + name);
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: false });
    expect(files.get("review-images")!.has("abc/one")).toBe(true);
    expect(removed).toHaveLength(2);
  });

  it("프로필 설정이 없어도 나머지는 정리하고 미정리로 남긴다", async () => {
    vi.stubEnv("SUPABASE_PROFILE_BUCKET", undefined);
    expect(await cleanWithdrawnPhotos("abc")).toEqual({ ok: false });
    expect(removed).toHaveLength(2);
    expect(files.get("profiles")!.has("abc/one")).toBe(true);
  });

  it("전체 기한 뒤 탈퇴 조회가 끝나도 삭제를 시작하지 않는다", async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    mocks.event.mockReturnValue(new Promise(resolve => { finish = () => resolve({ id: "late" }); }));
    const result = cleanWithdrawnPhotos("abc");
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ ok: false });
    finish();
    await vi.runAllTimersAsync();
    expect(requests).not.toHaveBeenCalled();
  });
});
