import sharp from "sharp";
import { sniffImage } from "@/lib/image-validation";

/** 디코드 상한. 파일 크기는 작아도 펼치면 메모리를 크게 쓰는 사진을 막는다. */
const MAX_PIXELS = 25_000_000;
const MAX_DIMENSION = 8_000;
const WEBP_QUALITY = 82;

const CONTENT_TYPE_BY_EXT = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

type ImageExt = keyof typeof CONTENT_TYPE_BY_EXT;

export interface NormalizedImage {
  readonly data: ArrayBuffer;
  readonly contentType: string;
  readonly ext: ImageExt;
}

/** cause는 디코더가 던진 오류일 때만 있다. 호출한 route는 cause가 있을 때만 로그를 남긴다. */
export interface ImageNormalizeError {
  readonly reason: "unsupported" | "multi-frame" | "dimensions" | "decode";
  readonly cause?: unknown;
}

export type ImageNormalizeResult =
  | { readonly ok: true; readonly value: NormalizedImage }
  | { readonly ok: false; readonly error: ImageNormalizeError };

/** 게시물·리뷰 사진의 저장 규격. 형식을 유지하면 PNG는 줄인 뒤에도 몇 배 크므로 WebP로 통일한다. */
export const POST_PHOTO_FORMAT = { maxEdge: 1600, format: "webp" } as const;

/**
 * 사진을 실제로 디코드해 방향을 바로잡고 다시 인코드한다. 메타데이터(EXIF·XMP)는 옮기지 않는다.
 * options가 없으면 크기와 형식을 유지한다.
 */
export async function normalizeImage(
  data: ArrayBuffer,
  options?: { readonly maxEdge: number; readonly format: "webp" },
): Promise<ImageNormalizeResult> {
  const inputExt = sniffImage(data);
  if (!inputExt) return { ok: false, error: { reason: "unsupported" } };
  try {
    const input = sharp(new Uint8Array(data), { animated: true, failOn: "error", limitInputPixels: MAX_PIXELS });
    const metadata = await input.metadata();
    if (metadata.pages !== undefined && metadata.pages !== 1) return { ok: false, error: { reason: "multi-frame" } };
    const width = metadata.autoOrient?.width ?? metadata.width;
    const height = metadata.autoOrient?.height ?? metadata.pageHeight ?? metadata.height;
    if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
      return { ok: false, error: { reason: "dimensions" } };
    }
    let image = input.rotate();
    if (options) {
      image = image.resize({ width: options.maxEdge, height: options.maxEdge, fit: "inside", withoutEnlargement: true });
    }
    const ext = options?.format ?? inputExt;
    const encoded = ext === "jpg" ? image.jpeg() : ext === "png" ? image.png() : image.webp(options ? { quality: WEBP_QUALITY } : undefined);
    const output = await encoded.toBuffer();
    // sharp가 native 바이너리를 못 읽고 WASM fallback으로 동작하면 출력이 SharedArrayBuffer 기반인데,
    // slice()로도 공유 상태가 유지돼 fetch body(BodyInit)가 거부한다. 복사해 공유되지 않는 buffer로 만든다.
    return { ok: true, value: { data: new Uint8Array(output).buffer, contentType: CONTENT_TYPE_BY_EXT[ext], ext } };
  } catch (cause) {
    return { ok: false, error: { reason: "decode", cause } };
  }
}
