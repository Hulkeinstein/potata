/** 브라우저 전용. 서버로 보내기 전에 사진을 줄인다. 서버는 이 결과를 믿지 않고 다시 검사·처리한다. */
const MAX_EDGE = 1600;
const KEEP_BELOW_BYTES = 1024 * 1024;
const JPEG_QUALITY = 0.85;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** Vercel의 요청 본문 상한(4.5MB)보다 작게 잡는다. 넘으면 서버 안내 없이 전송이 실패한다. */
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;

export type PreparedPhotos =
  | { readonly ok: true; readonly files: File[] }
  | { readonly ok: false; readonly reason: "photo-size" | "total-size" };

/** 바꿀 수 없는 사진은 원본을 돌려준다. 읽을 수 없는 사진인지는 서버가 판정해 안내한다. */
export async function shrinkPhoto(file: File): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  try {
    // canvas 결과에는 EXIF가 없어 서버가 방향을 바로잡을 수 없으므로 여기서 회전을 반영한다.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= MAX_EDGE && file.size <= KEEP_BELOW_BYTES) return file;

    const scale = Math.min(1, MAX_EDGE / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG에는 투명이 없어 칠하지 않으면 투명한 부분이 검게 나온다.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

/** 휴대폰 메모리를 아끼려고 한 장씩 줄인 뒤 크기를 확인한다. */
export async function preparePhotos(files: readonly File[]): Promise<PreparedPhotos> {
  const prepared: File[] = [];
  for (const file of files) prepared.push(await shrinkPhoto(file));
  if (prepared.some((file) => file.size > MAX_PHOTO_BYTES)) return { ok: false, reason: "photo-size" };
  if (prepared.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) return { ok: false, reason: "total-size" };
  return { ok: true, files: prepared };
}
