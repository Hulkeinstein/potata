import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { Prisma } from "@prisma/client";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { recomputeProductRating, hasPurchasedProduct } from "@/lib/reviews";
import type { Review, ReviewListResponse } from "@/types";
import { isAdmin } from "@/lib/admin";
import { uploadReviewImage, removeReviewImagesByUrl } from "@/lib/supabase-storage";
import {
  MAX_IMAGE_SIZE,
  MAX_REVIEW_IMAGES,
} from "@/lib/image-validation";
import { POST_PHOTO_FORMAT, normalizeImage, type NormalizedImage } from "@/lib/image-normalize";
import { consumeRateLimit } from "@/lib/rate-limit";
import { isDeclaredBodyTooLarge, multipartBodyLimit, requestBodyErrorResponse } from "@/lib/request-body";
import { requireCompletedProfile } from "@/lib/onboarding-gate";
import { logServerError, logServerWarn } from "@/lib/server-log";

const REVIEW_WINDOW_MS = 10 * 60 * 1000;
const REVIEW_WINDOW_LIMIT = 10;
const PAGE_SIZE = 20;
const QUERY_SIZE = PAGE_SIZE + 1;

const reviewSelect = {
  id: true,
  userId: true,
  productId: true,
  rating: true,
  comment: true,
  createdAt: true,
  updatedAt: true,
  imageUrls: true,
  user: { select: { name: true } },
} as const satisfies Prisma.ReviewSelect;

function toReview(r: Prisma.ReviewGetPayload<{ select: typeof reviewSelect }>): Review {
  return {
    id: r.id,
    userId: r.userId,
    userName: r.user.name ?? "",
    productId: r.productId,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    imageUrls: r.imageUrls,
  };
}

// GET: 공개 리뷰 목록 조회 (인증 불필요)
// 해당 productId 리뷰 최신순 목록(20건씩) + 첫 페이지의 본인 리뷰 + Product.rating(denormalized SSoT) 반환
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: productId } = await params;
    const viewerId = (await auth())?.user?.id;

    // 그 사이 지워졌거나 이 상품의 리뷰가 아니면 첫 페이지를 돌려준다. 화면이 중복을 뺀다.
    const cursor = new URL(request.url).searchParams.get("cursor");
    const start = cursor
      ? await prisma.review.findFirst({ where: { id: cursor, productId }, select: { id: true } })
      : null;

    const [rows, product, own] = await Promise.all([
      prisma.review.findMany({
        where: { productId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: QUERY_SIZE,
        ...(start ? { cursor: { id: start.id }, skip: 1 } : {}),
        select: reviewSelect,
      }),
      // rating/reviewCount는 Product 컬럼이 denormalized SSoT
      prisma.product.findUnique({
        where: { id: productId },
        select: { rating: true, reviewCount: true },
      }),
      // 뒤 페이지에 있어도 본인 리뷰는 바로 고칠 수 있어야 한다.
      viewerId && !start
        ? prisma.review.findUnique({ where: { userId_productId: { userId: viewerId, productId } }, select: reviewSelect })
        : null,
    ]);

    const reviews = rows.slice(0, PAGE_SIZE).map(toReview);

    const data: ReviewListResponse = {
      reviews,
      averageRating: product?.rating ?? null,
      reviewCount: product?.reviewCount ?? reviews.length,
      nextCursor: rows.length > PAGE_SIZE ? reviews[PAGE_SIZE - 1]?.id ?? null : null,
      ...(start ? {} : { myReview: own ? toReview(own) : null }),
    };

    // myReview가 보는 사람마다 다르다.
    return NextResponse.json({ success: true, data }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logServerError("[reviews GET] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 },
    );
  }
}

// POST: 리뷰 작성·수정(upsert) — 로그인 구매자 전용 (admin 우회 가능)
// 보안 게이트: auth → 파싱 → rating/comment 검증 → 상품 존재 → (admin OR 구매자) 게이트
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // 1. 인증 게이트 — session.user.id만 신뢰 (body userId 불신)
    // H1: session.user 존재만으론 부족 — id가 undefined인 세션이 게이트 우회 가능
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }
    const profileBlock = await requireCompletedProfile(session.user.id);
    if (profileBlock) return profileBlock;

    // 2. URL [id] param — body productId 불신
    const { id: productId } = await params;

    // multipart 본문은 파싱이 곧 버퍼링이므로, 선언 크기를 파싱 전에 먼저 본다.
    if (isDeclaredBodyTooLarge(request, multipartBodyLimit(MAX_IMAGE_SIZE, MAX_REVIEW_IMAGES))) {
      return requestBodyErrorResponse("too_large");
    }

    // 3. multipart 파싱 — 파싱 실패 시 400
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid request body" },
        { status: 400 },
      );
    }
    const rating = Number(form.get("rating"));
    const commentRaw = form.get("comment");
    // form 전송은 줄바꿈을 CRLF로 바꾼다. 화면과 같은 글자 수로 세도록 되돌린다.
    const comment = typeof commentRaw === "string" ? commentRaw.replace(/\r\n/g, "\n") : null;
    const files = form
      .getAll("images")
      .filter((f): f is File => f instanceof File);
    // keepImageUrls: 클라가 "유지할 기존 URL" 목록으로 전송 — 서버에서 본인 것만 필터
    const keepImageUrls = form
      .getAll("keepImageUrls")
      .filter((v): v is string => typeof v === "string");

    // 4. rating 검증(정수 1~5)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { success: false, error: "rating은 1~5 사이 정수여야 합니다." },
        { status: 400 },
      );
    }

    // 4-b. comment 타입/길이 검증 — 존재하면 string + 최대 2000자
    if (comment !== null) {
      if (comment.length > 2000) {
        return NextResponse.json(
          { success: false, error: "Comment too long (max 2000)" },
          { status: 400 },
        );
      }
    }

    // 5. 상품 존재 확인 — FK P2003을 사용자 친화 400으로 선차단
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!product) {
      return NextResponse.json(
        { success: false, error: "존재하지 않는 상품입니다." },
        { status: 400 },
      );
    }

    // 6. 권한 게이트 — admin 우회 OR 구매자
    if (
      !isAdmin(session.user.email) &&
      !(await hasPurchasedProduct(session.user.id, productId))
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "해당 상품을 구매한 사용자만 리뷰를 작성할 수 있습니다.",
        },
        { status: 403 },
      );
    }

    // 6-b. 작성·수정 빈도 — 사진을 읽기 전에 끊는다
    if (!(await consumeRateLimit(`review:write:${session.user.id}`, REVIEW_WINDOW_LIMIT, REVIEW_WINDOW_MS))) {
      return NextResponse.json(
        { success: false, code: "REVIEW_TOO_FREQUENT", error: "리뷰 요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요." },
        { status: 429 },
      );
    }

    // 7. 이미지 개수 검증 — kept(유지) + 신규 파일 총합 ≤ MAX_REVIEW_IMAGES
    if (keepImageUrls.length + files.length > MAX_REVIEW_IMAGES) {
      return NextResponse.json(
        { success: false, error: `이미지는 최대 ${MAX_REVIEW_IMAGES}장` },
        { status: 400 },
      );
    }
    // 새 파일만 저장 규격으로 다시 만든다. 유지하는 기존 URL은 다시 처리하지 않는다.
    const photos: NormalizedImage[] = [];
    for (const f of files) {
      if (f.size > MAX_IMAGE_SIZE) {
        return NextResponse.json(
          { success: false, error: "이미지는 5MB 이하여야 합니다." },
          { status: 400 },
        );
      }
      const normalized = await normalizeImage(await f.arrayBuffer(), POST_PHOTO_FORMAT);
      if (!normalized.ok) {
        if (normalized.error.cause !== undefined) logServerWarn("[reviews POST] image processing failed", normalized.error.cause);
        return NextResponse.json(
          { success: false, code: "IMAGE_UNREADABLE", error: "읽을 수 없는 사진이 있습니다." },
          { status: 400 },
        );
      }
      photos.push(normalized.value);
    }

    // 9. 이미지 업로드 — $transaction 밖 / 부분 실패 시 업로드 완료분 보상 삭제
    const uploaded: string[] = [];
    try {
      for (const photo of photos) {
        const { publicUrl } = await uploadReviewImage(session.user.id, photo);
        uploaded.push(publicUrl);
      }
    } catch (e) {
      // 업로드 도중 실패 — 완료된 것만 정리 후 re-throw(최상위 catch → 500)
      await removeReviewImagesByUrl(uploaded).catch((cleanupError) => logServerWarn("[reviews POST] compensation cleanup failed", cleanupError));
      throw e;
    }

    // 10. comment 정규화 — 빈 문자열 → null
    const normalizedComment =
      comment && comment.trim() !== "" ? comment.trim() : null;

    let saved;
    try {
      saved = await writeAsMember({ self: session.user.id }, async (tx) => {
        // 업로드 중 교체된 사진을 다시 연결하거나 지우지 않도록 잠금 뒤에 대조한다.
        const prev = await tx.review.findUnique({
          where: { userId_productId: { userId: session.user.id, productId } },
          select: { imageUrls: true },
        });
        const prevUrls = prev?.imageUrls ?? [];
        const kept = [...new Set(keepImageUrls.filter((url) => prevUrls.includes(url)))];
        const finalImageUrls = [...kept, ...uploaded];
        const r = await tx.review.upsert({
          where: {
            userId_productId: { userId: session.user.id, productId },
          },
          create: {
            userId: session.user.id,
            productId,
            rating,
            comment: normalizedComment,
            imageUrls: finalImageUrls,
          },
          update: {
            rating,
            comment: normalizedComment,
            imageUrls: finalImageUrls,
          },
        });
        await recomputeProductRating(tx, productId);
        return { review: r, removed: prevUrls.filter((url) => !kept.includes(url)) };
      });
    } catch (e) {
      // DB 실패 보상: 신규 업로드분만 삭제(kept는 기존 것 — Storage에서 지우면 안 됨)
      await removeReviewImagesByUrl(uploaded).catch((cleanupError) => logServerWarn("[reviews POST] compensation cleanup failed", cleanupError));
      throw e;
    }

    const { review, removed } = saved;
    await removeReviewImagesByUrl(removed).catch((cleanupError) => logServerWarn("[reviews POST] post-commit cleanup failed", cleanupError));

    // 13. 캐시 무효화 — 상품 상세 페이지 + 카탈로그 태그
    revalidatePath(`/product/${productId}`);
    revalidateTag("products", {});

    return NextResponse.json({ success: true, data: review }, { status: 201 });
  } catch (error) {
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[reviews POST] error:", error);
    // P2002: upsert 동시 요청 경쟁 시 unique 충돌 → 409
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { success: false, error: "Review already exists" },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 },
    );
  }
}

// DELETE: 본인 리뷰 삭제 — 로그인 구매자 전용
// 보안 게이트: auth → 본인 리뷰 존재 확인(없으면 404, 타인 것 자동 unreachable)
// $transaction: review.delete + recomputeProductRating (원자적 집계)
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // 1. 인증 게이트 — session.user.id만 신뢰
    // H1: session.user 존재만으론 부족 — id가 undefined인 세션이 게이트 우회 가능
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // 2. URL [id] param
    const { id: productId } = await params;

    const existing = await writeAsMember({ self: session.user.id }, async (tx) => {
      const where = { userId_productId: { userId: session.user.id, productId } };
      const review = await tx.review.findUnique({ where, select: { id: true, imageUrls: true } });
      if (!review) return null;
      await tx.review.delete({ where });
      await recomputeProductRating(tx, productId);
      return review;
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "리뷰를 찾을 수 없습니다." },
        { status: 404 },
      );
    }

    // 5. Storage 이미지 전량 정리 — $transaction 성공 후(밖) 실행, 실패 무시(정리 실패가 응답 실패로 전파되지 않도록)
    await removeReviewImagesByUrl(existing.imageUrls).catch((cleanupError) => logServerWarn("[reviews DELETE] post-commit cleanup failed", cleanupError));

    // 6. 캐시 무효화 — 상품 상세 페이지 + 카탈로그 태그
    revalidatePath(`/product/${productId}`);
    revalidateTag("products", {});

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[reviews DELETE] error:", error);
    // P2002: 동시 요청 경쟁 시 unique 충돌 → 409
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { success: false, error: "Review already exists" },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 },
    );
  }
}
