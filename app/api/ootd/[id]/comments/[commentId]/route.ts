import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { logServerError } from "@/lib/server-log";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";

type RouteContext = { params: Promise<{ id: string; commentId: string }> };

const missing = () => NextResponse.json({ success: false, error: "댓글을 찾을 수 없습니다." }, { status: 404 });
const forbidden = () => NextResponse.json({ success: false, error: "본인 댓글만 삭제할 수 있습니다." }, { status: 403 });

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const { id: postId, commentId } = await params;
    const userId = session.user.id;
    const query = {
      where: { id: commentId, postId },
      select: { id: true, userId: true },
    } as const;
    const existing = await prisma.oOTDComment.findFirst(query);
    if (!existing) return missing();
    if (existing.userId !== userId) return forbidden();
    const post = await prisma.oOTDPost.findUnique({ where: { id: postId }, select: { userId: true } });
    if (!post) return missing();

    return await writeAsMember({ self: userId, others: [post.userId] }, async (tx) => {
      const current = await tx.oOTDPost.findUnique({ where: { id: postId }, select: { userId: true } });
      if (!current || current.userId !== post.userId) return missing();
      const comment = await tx.oOTDComment.findFirst(query);
      if (!comment) return missing();
      if (comment.userId !== userId) return forbidden();
      await tx.oOTDComment.delete({ where: { id: comment.id } });
      return NextResponse.json({ success: true, data: { id: comment.id } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[ootd comment DELETE] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
