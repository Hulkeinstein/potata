import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { POST_PHOTO_FORMAT, normalizeImage } from "./image-normalize";

const solid = (width: number, height: number, alpha = 1) =>
  sharp({ create: { width, height, channels: 4, background: { r: 200, g: 40, b: 40, alpha } } });
const toData = (buffer: Buffer): ArrayBuffer => new Uint8Array(buffer).buffer;
const read = async (data: ArrayBuffer) => sharp(new Uint8Array(data)).metadata();

describe("normalizeImage", () => {
  it.each(["jpeg", "png", "webp"] as const)("저장 규격을 주면 %s 사진을 WebP로 줄인다", async (format) => {
    const result = await normalizeImage(toData(await solid(2000, 1000).toFormat(format).toBuffer()), POST_PHOTO_FORMAT);
    if (!result.ok) throw new Error(result.error.reason);
    expect(result.value).toMatchObject({ contentType: "image/webp", ext: "webp" });
    expect(await read(result.value.data)).toMatchObject({ format: "webp", width: 1600, height: 800 });
  });

  it("작은 사진은 키우지 않고 투명한 부분을 유지한다", async () => {
    const result = await normalizeImage(toData(await solid(400, 300, 0.3).png().toBuffer()), POST_PHOTO_FORMAT);
    if (!result.ok) throw new Error(result.error.reason);
    expect(await read(result.value.data)).toMatchObject({ width: 400, height: 300, hasAlpha: true });
  });

  it("XMP와 EXIF를 옮기지 않는다", async () => {
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>';
    const source = await solid(40, 30).withExif({ IFD0: { Make: "Test" } }).withXmp(xmp).jpeg().toBuffer();
    const before = await sharp(source).metadata();
    expect([before.exif, before.xmp].every(Boolean)).toBe(true);
    const result = await normalizeImage(toData(source), POST_PHOTO_FORMAT);
    if (!result.ok) throw new Error(result.error.reason);
    const after = await read(result.value.data);
    expect([after.exif, after.xmp]).toEqual([undefined, undefined]);
  });

  it("규격이 없으면 형식과 크기를 유지한다", async () => {
    const result = await normalizeImage(toData(await solid(2000, 1000).png().toBuffer()));
    if (!result.ok) throw new Error(result.error.reason);
    expect(result.value).toMatchObject({ contentType: "image/png", ext: "png" });
    expect(await read(result.value.data)).toMatchObject({ format: "png", width: 2000, height: 1000 });
  });

  it("사진이 아니면 unsupported, 여러 프레임이면 multi-frame이고 cause가 없다", async () => {
    expect(await normalizeImage(toData(Buffer.from("<html></html>")))).toEqual({ ok: false, error: { reason: "unsupported" } });
    const frames = await sharp([await solid(20, 20).png().toBuffer(), await solid(20, 20, 0.5).png().toBuffer()], { join: { animated: true } })
      .webp()
      .toBuffer();
    expect(await normalizeImage(toData(frames), POST_PHOTO_FORMAT)).toEqual({ ok: false, error: { reason: "multi-frame" } });
  });

  it("한 변이 8000을 넘으면 dimensions", async () => {
    expect(await normalizeImage(toData(await solid(8001, 10).png().toBuffer()))).toEqual({ ok: false, error: { reason: "dimensions" } });
  });

  it("잘린 사진과 2500만 픽셀 초과는 거부한다", async () => {
    const whole = await solid(600, 600).jpeg().toBuffer();
    expect(await normalizeImage(toData(whole.subarray(0, whole.length >> 1)))).toMatchObject({ ok: false, error: { reason: "decode", cause: expect.any(Error) } });
    const huge = await solid(6000, 4200).jpeg().toBuffer();
    // 크기를 직접 재기 전에 디코더의 상한이 먼저 막는다.
    expect(await normalizeImage(toData(huge), POST_PHOTO_FORMAT)).toMatchObject({ ok: false, error: { reason: "decode" } });
  });
});
