import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import type { OOTDCommentItem } from "@/types";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { requireCompletedProfile } from "@/lib/onboarding-gate";
import { limitActivity } from "@/lib/activity-limit";
import { logServerError } from "@/lib/server-log";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";

const PAGE_SIZE = 20;
const QUERY_SIZE = PAGE_SIZE + 1;
const publicAuthor = { id: true, name: true, handle: true, avatar: true } as const;

type RouteContext = { params: Promise<{ id: string }> };

function mapComment(
  row: {
    id: string;
    postId: string;
    content: string;
    createdAt: Date;
    user: { id: string; name: string; handle: string | null; avatar: string | null };
  },
  viewerId: string | undefined,
): OOTDCommentItem {
  return {
    id: row.id,
    postId: row.postId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    author: row.user,
    isMine: viewerId === row.user.id,
  };
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const { id: postId } = await params;
    const session = await auth();
    const cursor = new URL(request.url).searchParams.get("cursor");

    const post = await prisma.oOTDPost.findUnique({ where: { id: postId }, select: { id: true } });
    if (!post) {
      return NextResponse.json({ success: false, error: "게시물을 찾을 수 없습니다." }, { status: 404 });
    }
    // 그 사이 지워졌거나 이 게시물의 댓글이 아니면 첫 페이지를 돌려준다. 화면이 중복을 뺀다.
    const start = cursor
      ? await prisma.oOTDComment.findFirst({ where: { id: cursor, postId }, select: { id: true } })
      : null;

    const rows = await prisma.oOTDComment.findMany({
      where: { postId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: QUERY_SIZE,
      ...(start ? { cursor: { id: start.id }, skip: 1 } : {}),
      select: {
        id: true,
        postId: true,
        content: true,
        createdAt: true,
        user: { select: publicAuthor },
      },
    });
    const viewerId = session?.user?.id;
    const items = rows.slice(0, PAGE_SIZE);
    return NextResponse.json({
      success: true,
      data: {
        items: items.map((row) => mapComment(row, viewerId)),
        nextCursor: rows.length > PAGE_SIZE ? items[PAGE_SIZE - 1]?.id ?? null : null,
      },
    });
  } catch (error) {
    logServerError("[ootd comments GET] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const profileBlock = await requireCompletedProfile(session.user.id);
    if (profileBlock) return profileBlock;
    const burstLimit = await limitActivity("comment", session.user.id);
    if (burstLimit) return burstLimit;
    const { id: postId } = await params;
    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }
    const body = parsedBody.value;
    if (typeof body !== "object" || body === null || !("content" in body) || typeof body.content !== "string") {
      return NextResponse.json({ success: false, error: "댓글 내용을 입력해 주세요." }, { status: 400 });
    }
    const content = body.content.trim();
    if (content.length === 0 || content.length > 500) {
      return NextResponse.json({ success: false, error: "댓글은 1자 이상 500자 이하여야 합니다." }, { status: 400 });
    }
    const post = await prisma.oOTDPost.findUnique({
      where: { id: postId },
      select: { id: true, userId: true },
    });
    if (!post) {
      return NextResponse.json({ success: false, error: "게시물을 찾을 수 없습니다." }, { status: 404 });
    }

    // 잘못된 요청이 하루 횟수를 쓰지 않도록 저장 직전에 센다.
    const activityLimit =
      (await limitActivity("commentOnPost", session.user.id, postId)) ?? (await limitActivity("commentDaily", session.user.id));
    if (activityLimit) return activityLimit;

    const comment = await writeAsMember({ self: session.user.id, others: [post.userId] }, async (tx) => {
      const current = await tx.oOTDPost.findUnique({ where: { id: postId }, select: { userId: true } });
      if (!current || current.userId !== post.userId) return null;

      const created = await tx.oOTDComment.create({
        data: { postId, userId: session.user.id, content },
        select: {
          id: true,
          postId: true,
          content: true,
          createdAt: true,
          user: { select: publicAuthor },
        },
      });
      if (post.userId !== session.user.id) {
        await tx.notification.create({
          data: {
            recipientId: post.userId,
            actorId: session.user.id,
            postId,
            type: "COMMENT",
            sourceCommentId: created.id,
          },
        });
      }
      return created;
    });
    if (!comment) {
      return NextResponse.json({ success: false, error: "게시물을 찾을 수 없습니다." }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, data: mapComment(comment, session.user.id) },
      { status: 201 },
    );
  } catch (error) {
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    // 작성자의 게시물 삭제가 댓글 저장보다 먼저 확정될 수 있다.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return NextResponse.json({ success: false, error: "게시물을 찾을 수 없습니다." }, { status: 404 });
    }
    logServerError("[ootd comments POST] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
