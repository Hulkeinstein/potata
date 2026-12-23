import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { preparePhotos, shrinkPhoto } from "./shrink-photo";

const MB = 1024 * 1024;
const photo = (size: number, name = "look.png", type = "image/png") => new File([new Uint8Array(size)], name, { type });

/** jsdom에는 디코더와 canvas가 없어 호출만 확인한다. 실제 축소·회전은 브라우저에서 따로 확인해야 한다. */
const draw = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
const close = vi.fn();
const decode = vi.fn();
let output: Blob | null;
let canvasSize: [number, number];

beforeEach(() => {
  vi.clearAllMocks();
  output = new Blob([new Uint8Array(1000)], { type: "image/jpeg" });
  decode.mockResolvedValue({ width: 4032, height: 3024, close });
  vi.stubGlobal("createImageBitmap", decode);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(draw as unknown as RenderingContext as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done) {
    canvasSize = [this.width, this.height];
    done(output);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shrinkPhoto", () => {
  it("큰 사진은 방향을 반영해 긴 변 1600의 JPEG로 바꾼다", async () => {
    const file = photo(3 * MB);
    const result = await shrinkPhoto(file);
    expect(decode).toHaveBeenCalledWith(file, { imageOrientation: "from-image" });
    expect(canvasSize).toEqual([1600, 1200]);
    expect([result.name, result.type, result.size]).toEqual(["look.jpg", "image/jpeg", 1000]);
    expect(draw.fillRect).toHaveBeenCalledBefore(draw.drawImage);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("작고 가벼운 사진은 그대로, 크기만 작고 무거운 사진은 키우지 않고 다시 압축한다", async () => {
    decode.mockResolvedValue({ width: 800, height: 600, close });
    const light = photo(1000);
    expect(await shrinkPhoto(light)).toBe(light);
    expect((await shrinkPhoto(photo(2 * MB))).size).toBe(1000);
    expect(canvasSize).toEqual([800, 600]);
  });

  it("디코드하거나 변환할 수 없으면 원본을 돌려준다", async () => {
    const file = photo(3 * MB);
    output = null;
    expect(await shrinkPhoto(file)).toBe(file);
    decode.mockRejectedValue(new Error("cannot decode"));
    expect(await shrinkPhoto(file)).toBe(file);
  });
});

describe("preparePhotos", () => {
  it("줄인 뒤의 크기로 판단한다", async () => {
    const result = await preparePhotos([photo(8 * MB), photo(8 * MB)]);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.files.map((file) => file.size)).toEqual([1000, 1000]);
  });

  it("줄이지 못한 사진은 한 장 5MB, 합계 4MB를 넘으면 거부한다", async () => {
    decode.mockRejectedValue(new Error("cannot decode"));
    expect(await preparePhotos([photo(5 * MB + 1)])).toEqual({ ok: false, reason: "photo-size" });
    expect(await preparePhotos([photo(2 * MB), photo(2 * MB + 1)])).toEqual({ ok: false, reason: "total-size" });
    expect((await preparePhotos([photo(2 * MB), photo(2 * MB)])).ok).toBe(true);
  });
});
