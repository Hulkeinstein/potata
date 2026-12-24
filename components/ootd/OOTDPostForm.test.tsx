import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OOTDPostForm } from "./OOTDPostForm";

const language = vi.hoisted(() => ({ locale: "ko" }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));

const MB = 1024 * 1024;
const photo = (size = 1000) => new File([new Uint8Array(size)], "look.jpg", { type: "image/jpeg" });
const send = vi.fn();
const onPosted = vi.fn();

function open(files: File[]) {
  const ko = language.locale === "ko";
  render(<OOTDPostForm products={[]} onClose={vi.fn()} onPosted={onPosted} />);
  fireEvent.change(screen.getByLabelText(ko ? "사진 (최대 5장)" : "Photos (up to 5)"), { target: { files } });
  fireEvent.change(screen.getByLabelText(ko ? "이 착장을 설명해보세요..." : "Describe this look..."), { target: { value: "오늘 착장" } });
  fireEvent.click(screen.getByRole("button", { name: ko ? "게시하기" : "Post" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  language.locale = "ko";
  // 태그 선택기가 여는 최근 구매 조회는 게시 요청과 섞이지 않게 따로 답한다.
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url === "/api/ootd" ? send(url, init) : Promise.resolve({ ok: false, json: async () => ({ success: false }) }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OOTDPostForm", () => {
  it.each([
    ["ko", "OOTD_DAILY_LIMIT", /오늘 올릴 수 있는 게시물을 모두/],
    ["ko", "OOTD_STORED_LIMIT", /예전 게시물을 지우면/],
    ["ko", "OOTD_TOO_FREQUENT", /요청이 너무 잦아요/],
    ["ko", "IMAGE_UNREADABLE", /읽을 수 없는 사진/],
    ["ko", undefined, /게시에 실패했어요/],
    ["en", "OOTD_DAILY_LIMIT", /today's post limit/],
    ["en", "OOTD_STORED_LIMIT", /Delete an older post/],
    ["en", "OOTD_TOO_FREQUENT", /Too many attempts/],
    ["en", "IMAGE_UNREADABLE", /could not be read/],
  ])("%s %s 안내를 보여 주고 입력을 유지하며 다시 보내지 않는다", async (locale, code, message) => {
    language.locale = locale;
    send.mockResolvedValue({ ok: false, json: async () => ({ success: false, code }) });
    open([photo()]);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByDisplayValue("오늘 착장")).toBeTruthy();
    expect(screen.getByText(/^1 /)).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(1);
    expect(onPosted).not.toHaveBeenCalled();
  });

  it("합계가 너무 크면 보내지 않고 안내한다", async () => {
    open([photo(3 * MB), photo(3 * MB)]);
    expect(await screen.findByText(/사진 수를 줄여주세요/)).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it("원본이 아니라 줄인 사진을 보낸다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4000, height: 3000, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob([new Uint8Array(77)], { type: "image/jpeg" })));
    send.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { id: "p" } }) });
    open([photo(3 * MB), photo(3 * MB)]);
    await waitFor(() => expect(onPosted).toHaveBeenCalledTimes(1));
    const sent = (send.mock.calls[0][1].body as FormData).getAll("images") as File[];
    expect(sent.map((file) => file.size)).toEqual([77, 77]);
  });

  it("응답이 JSON이 아니어도 입력을 유지하고 다시 누를 수 있다", async () => {
    send.mockResolvedValue({ ok: false, json: async () => { throw new SyntaxError("not json"); } });
    open([photo()]);
    expect(await screen.findByText("네트워크 오류가 발생했어요.")).toBeTruthy();
    expect(screen.getByDisplayValue("오늘 착장")).toBeTruthy();
    expect(screen.getByRole("button", { name: "게시하기" })).toHaveProperty("disabled", false);
  });

  it("정상이면 사진과 글을 보낸다", async () => {
    send.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { id: "p" } }) });
    open([photo(), photo()]);
    await waitFor(() => expect(onPosted).toHaveBeenCalledTimes(1));
    const body = send.mock.calls[0][1].body as FormData;
    expect(body.getAll("images")).toHaveLength(2);
    expect(body.get("caption")).toBe("오늘 착장");
    expect(screen.getByDisplayValue("오늘 착장")).toHaveProperty("maxLength", 2000);
  });
});
