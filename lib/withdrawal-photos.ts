import "server-only";
import { ACCOUNT_WITHDRAWAL_SOURCE } from "@/lib/member-write";
import { prisma } from "@/lib/prisma";
import { logServerError } from "@/lib/server-log";
import {
  getProfileBucket, listImagePaths, OOTD_BUCKET, removeImagesByPath, REVIEW_BUCKET,
} from "@/lib/supabase-storage";

const PAGE_SIZE = 100;
const REQUEST_MS = 3_000;
const TOTAL_MS = 10_000;

async function cleanBucket(bucket: string, prefix: string, deadline: AbortSignal) {
  function requestSignal() {
    deadline.throwIfAborted();
    return AbortSignal.any([deadline, AbortSignal.timeout(REQUEST_MS)]);
  }

  // 삭제로 다음 페이지가 앞당겨지므로 모든 이름을 검증한 뒤에만 삭제한다.
  const paths: string[] = [];
  for (;;) {
    const page = await listImagePaths(bucket, prefix, PAGE_SIZE, paths.length, requestSignal());
    paths.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  for (let start = 0; start < paths.length; start += PAGE_SIZE) {
    await removeImagesByPath(bucket, paths.slice(start, start + PAGE_SIZE), requestSignal());
  }
  const remaining = await listImagePaths(bucket, prefix, PAGE_SIZE, 0, requestSignal());
  return remaining.length === 0;
}

type PhotoSource = "withdrawal" | "fileOnly";

async function cleanConfirmed(userId: string, source: PhotoSource, deadline: AbortSignal) {
  // 백업 뒤 가입한 회원만 복원본에 행이 없다. 행이 남아 있으면 먼저 탈퇴를 다시 적용해야 한다.
  const confirmed = source === "fileOnly"
    ? (await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })) === null
    : await prisma.userConsent.findFirst({
      where: { userId, source: ACCOUNT_WITHDRAWAL_SOURCE }, select: { id: true },
    });
  if (!confirmed || deadline.aborted) return false;

  const buckets = [() => OOTD_BUCKET, () => REVIEW_BUCKET, getProfileBucket];
  const results = await Promise.allSettled(buckets.map(async bucket => cleanBucket(bucket(), `${userId}/`, deadline)));
  return results.every(result => result.status === "fulfilled" && result.value);
}

export function cleanWithdrawnPhotos(userId: string) {
  return cleanPhotos(userId, "withdrawal");
}

export function cleanFileOnlyPhotos(userId: string) {
  return cleanPhotos(userId, "fileOnly");
}

async function cleanPhotos(userId: string, source: PhotoSource): Promise<{ ok: true } | { ok: false }> {
  if (!userId?.trim() || /[\\/]/.test(userId) || userId === ".." || userId === ".") return { ok: false };
  const controller = new AbortController();
  // DB 조회가 늦어져도 응답을 돌려주고 뒤늦은 삭제 시작을 막는다.
  const timeout = setTimeout(() => controller.abort(), TOTAL_MS);
  try {
    const expired = new Promise<false>(resolve => {
      controller.signal.addEventListener("abort", () => resolve(false), { once: true });
    });
    if (await Promise.race([cleanConfirmed(userId, source, controller.signal), expired])) return { ok: true };
  } catch {
    // 조회 실패도 같은 재처리 대상으로 남기고 원본 오류는 전달하지 않는다.
  } finally {
    clearTimeout(timeout);
  }
  logServerError("[withdrawal-photos] pending", new Error("사진 미정리"));
  return { ok: false };
}
