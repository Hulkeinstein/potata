import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { removeOOTDImagesByUrl } from "@/lib/supabase-storage";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { OOTD_CAPTION_MAX } from "@/lib/ootd-policy";
import { limitActivity } from "@/lib/activity-limit";
import { logServerError, logServerWarn } from "@/lib/server-log";

// PATCH: 본인 게시물 caption만 수정. 이미지·상품 태그·작성자는 변경하지 않는다.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const editLimit = await limitActivity("edit", session.user.id);
    if (editLimit) return editLimit;

    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json(
        { success: false, error: "Invalid request body" },
        { status: 400 }
      );
    }
    const body = parsedBody.value;

    const caption =
      typeof body === "object" && body !== null && "caption" in body
        ? body.caption
        : undefined;
    if (typeof caption !== "string") {
      return NextResponse.json(
        { success: false, error: "caption은 문자열이어야 합니다." },
        { status: 400 }
      );
    }

    const normalizedCaption = caption.trim() || null;
    if (normalizedCaption !== null && normalizedCaption.length > OOTD_CAPTION_MAX) {
      return NextResponse.json(
        { success: false, error: `caption은 ${OOTD_CAPTION_MAX}자 이하여야 합니다.` },
        { status: 400 }
      );
    }

    const { id } = await params;
    const post = await prisma.oOTDPost.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });
    if (!post) {
      return NextResponse.json(
        { success: false, error: "게시물을 찾을 수 없습니다." },
        { status: 404 }
      );
    }
    if (post.userId !== session.user.id) {
      return NextResponse.json(
        { success: false, error: "본인 게시물만 수정할 수 있습니다." },
        { status: 403 }
      );
    }

    const updated = await prisma.oOTDPost.update({
      where: { id },
      data: { caption: normalizedCaption },
      select: { id: true, caption: true },
    });

    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch (error) {
    logServerError("[ootd PATCH] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}

// DELETE: 본인 게시물 삭제 → DB 삭제(Cascade) 후 Storage 파일 동기 삭제(고아 방지)
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;
    const { id } = await params;

    const post = await prisma.oOTDPost.findUnique({
      where: { id },
      select: { id: true, userId: true, imageUrls: true },
    });
    if (!post) {
      return NextResponse.json({ success: false, error: "게시물을 찾을 수 없습니다." }, { status: 404 });
    }
    if (post.userId !== userId) {
      return NextResponse.json(
        { success: false, error: "본인 게시물만 삭제할 수 있습니다." },
        { status: 403 }
      );
    }

    // DB 먼저 삭제(Cascade로 likes/태그 자동 정리) → 그다음 Storage 파일 삭제
    await prisma.oOTDPost.delete({ where: { id } });
    await removeOOTDImagesByUrl(post.imageUrls).catch((e) =>
      logServerWarn("[ootd DELETE] Storage 정리 실패(고아 파일 가능):", e)
    );

    return NextResponse.json({ success: true, data: { id } }, { status: 200 });
  } catch (error) {
    logServerError("[ootd DELETE] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
