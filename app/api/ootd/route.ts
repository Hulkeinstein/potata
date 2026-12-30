import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { uploadOOTDImage, removeOOTDImagesByUrl } from "@/lib/supabase-storage";
import { POST_PHOTO_FORMAT, normalizeImage, type NormalizedImage } from "@/lib/image-normalize";
import { OOTD_CAPTION_MAX, OOTD_DAILY_LIMIT, OOTD_MAX_TAGS, OOTD_STORED_LIMIT } from "@/lib/ootd-policy";
import { DAY_MS, consumeRateLimit, consumeSharedRateLimit } from "@/lib/rate-limit";
import type { OOTDFeedData, OOTDFeedItem } from "@/types";
import { isDeclaredBodyTooLarge, multipartBodyLimit, requestBodyErrorResponse } from "@/lib/request-body";
import { requireCompletedProfile } from "@/lib/onboarding-gate";
import { logServerError, logServerWarn } from "@/lib/server-log";

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_IMAGES = 5;
const FEED_TAKE = 12;
const POST_WINDOW_MS = 10 * 60 * 1000;
const POST_WINDOW_LIMIT = 20;

function postError(code: string, error: string, status: number) {
  return NextResponse.json({ success: false, code, error }, { status });
}

// POST: OOTD 게시 — 한도·입력 검증 → 사진 처리 → Storage 업로드(여러 장) → 태그와 함께 DB 생성(실패 시 보상 삭제)
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const profileBlock = await requireCompletedProfile(session.user.id);
    if (profileBlock) return profileBlock;
    const userId = session.user.id;

    if (!(await consumeRateLimit(`ootd:create:${userId}`, POST_WINDOW_LIMIT, POST_WINDOW_MS))) {
      return postError("OOTD_TOO_FREQUENT", "게시 요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.", 429);
    }

    // multipart 본문은 파싱이 곧 버퍼링이므로, 선언 크기를 파싱 전에 먼저 본다.
    if (isDeclaredBodyTooLarge(req, multipartBodyLimit(MAX_SIZE, MAX_IMAGES))) {
      return requestBodyErrorResponse("too_large");
    }

    if ((await prisma.oOTDPost.count({ where: { userId } })) >= OOTD_STORED_LIMIT) {
      return postError("OOTD_STORED_LIMIT", `게시물은 ${OOTD_STORED_LIMIT}개까지 보관할 수 있습니다.`, 409);
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }
    const files = form.getAll("images").filter((f): f is File => f instanceof File);
    const captionRaw = form.get("caption");
    // form 전송은 줄바꿈을 CRLF로 바꾼다. 화면과 같은 글자 수로 세도록 되돌린다.
    const caption = typeof captionRaw === "string" && captionRaw.trim() ? captionRaw.replace(/\r\n/g, "\n").trim() : null;
    const productIds = [
      ...new Set(form.getAll("productIds").map((v) => String(v)).filter((v) => v.length > 0)),
    ];

    // 1. 입력 검증 — 비용이 큰 사진 처리보다 먼저 끝낸다
    if (files.length < 1 || files.length > MAX_IMAGES) {
      return NextResponse.json(
        { success: false, error: `이미지는 1~${MAX_IMAGES}장이어야 합니다.` },
        { status: 400 }
      );
    }
    if (caption !== null && caption.length > OOTD_CAPTION_MAX) {
      return NextResponse.json(
        { success: false, error: `caption은 ${OOTD_CAPTION_MAX}자 이하여야 합니다.` },
        { status: 400 }
      );
    }
    if (productIds.length > OOTD_MAX_TAGS) {
      return NextResponse.json(
        { success: false, error: `상품 태그는 ${OOTD_MAX_TAGS}개까지 가능합니다.` },
        { status: 400 }
      );
    }
    for (const f of files) {
      if (!(f.type in ALLOWED_TYPES)) {
        return NextResponse.json(
          { success: false, error: "jpg/png/webp 이미지만 업로드할 수 있습니다." },
          { status: 400 }
        );
      }
      if (f.size > MAX_SIZE) {
        return NextResponse.json(
          { success: false, error: "이미지는 5MB 이하여야 합니다." },
          { status: 400 }
        );
      }
    }

    // 2. 태그 상품 FK 선검증 (업로드 전 — 실패 시 업로드 낭비/보상 불필요)
    if (productIds.length > 0) {
      const found = await prisma.product.findMany({
        where: { id: { in: productIds }, isActive: true },
        select: { id: true },
      });
      if (found.length !== productIds.length) {
        return NextResponse.json(
          { success: false, error: "존재하지 않는 상품이 태그에 포함됐습니다." },
          { status: 400 }
        );
      }
    }

    // 3. 사진 처리 — 선언된 형식을 믿지 않고 디코드해 저장 규격으로 다시 만든다. 메모리를 아끼려고 한 장씩 처리한다.
    const photos: NormalizedImage[] = [];
    for (const f of files) {
      const normalized = await normalizeImage(await f.arrayBuffer(), POST_PHOTO_FORMAT);
      if (!normalized.ok) {
        if (normalized.error.cause !== undefined) logServerWarn("[ootd POST] image processing failed", normalized.error.cause);
        return postError("IMAGE_UNREADABLE", "읽을 수 없는 사진이 있습니다.", 400);
      }
      photos.push(normalized.value);
    }

    // 잘못된 요청이 하루 횟수를 쓰지 않도록 모든 검증이 끝난 뒤에 센다.
    if (!(await consumeSharedRateLimit(`ootd:day:${userId}`, OOTD_DAILY_LIMIT, DAY_MS)).allowed) {
      return postError("OOTD_DAILY_LIMIT", `게시물은 하루 ${OOTD_DAILY_LIMIT}개까지 올릴 수 있습니다.`, 429);
    }

    const imageUrls: string[] = [];
    let post;
    try {
      for (const photo of photos) {
        const { publicUrl } = await uploadOOTDImage(userId, photo);
        imageUrls.push(publicUrl);
      }
      post = await writeAsMember({ self: userId }, async (tx) => {
        // 업로드 중 다른 요청이 마지막 보관 자리를 쓸 수 있다.
        if ((await tx.oOTDPost.count({ where: { userId } })) >= OOTD_STORED_LIMIT) return null;
        return tx.oOTDPost.create({
          data: {
            userId,
            imageUrls,
            caption,
            products: { create: productIds.map((productId) => ({ productId })) },
          },
          select: { id: true },
        });
      });
    } finally {
      if (!post) {
        await removeOOTDImagesByUrl(imageUrls).catch((cleanupError) => logServerWarn("[ootd POST] compensation cleanup failed", cleanupError));
      }
    }
    if (!post) {
      return postError("OOTD_STORED_LIMIT", `게시물은 ${OOTD_STORED_LIMIT}개까지 보관할 수 있습니다.`, 409);
    }
    return NextResponse.json({ success: true, data: { id: post.id } }, { status: 200 });
  } catch (error) {
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[ootd POST] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}

// GET: 피드 — cursor pagination 최신순 + likeCount + isLiked + 작성자 + 태그 상품
// tab=all(기본): 비로그인 공개. tab=following: 인증 필수 + 팔로잉 유저 게시물만.
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tab = searchParams.get("tab") === "following" ? "following" : "all";
    const cursor = searchParams.get("cursor");

    const session = await auth();
    const userId = session?.user?.id ?? null;

    // tab=following은 인증 필수(tab=all은 비로그인 공개)
    if (tab === "following" && !userId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    // 팔로잉 필터: 내가 팔로우하는 유저(followers.some.followerId=나) 게시물만
    const whereClause =
      tab === "following"
        ? { user: { followers: { some: { followerId: userId! } } } }
        : {};

    const posts = await prisma.oOTDPost.findMany({
      take: FEED_TAKE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { createdAt: "desc" },
      where: whereClause,
      include: {
        user: { select: { id: true, name: true, handle: true, avatar: true } },
        products: { include: { product: true } },
        // 비로그인(userId=null) 시 "__none__"으로 빈 배열 보장 → isLiked false
        likes: { where: { userId: userId ?? "__none__" }, select: { id: true } },
        _count: { select: { likes: true, comments: true } },
      },
    });

    const items: OOTDFeedItem[] = posts.map((p) => ({
      id: p.id,
      imageUrls: p.imageUrls,
      caption: p.caption,
      createdAt: p.createdAt.toISOString(),
      author: { id: p.user.id, name: p.user.name, handle: p.user.handle, avatar: p.user.avatar },
      products: p.products.map((op) => ({
        id: op.product.id,
        name: op.product.name,
        brand: op.product.brand,
        imageUrl: op.product.imageUrl,
      })),
      likeCount: p._count.likes,
      commentCount: p._count.comments,
      isLiked: p.likes.length > 0,
    }));

    const nextCursor = posts.length === FEED_TAKE ? posts[posts.length - 1].id : null;
    const data: OOTDFeedData = { items, nextCursor };
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) {
    logServerError("[ootd GET] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
