import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { MemberWriteError, memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { prisma } from "@/lib/prisma";
import { getProfileStatus, profileStatusResponse } from "@/lib/onboarding-gate";
import { limitActivity } from "@/lib/activity-limit";
import { logServerError } from "@/lib/server-log";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";

type RouteContext = { params: Promise<{ id: string }> };

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function POST(_request: NextRequest, { params }: RouteContext) {
  let profileBlock: NextResponse | null = null;
  const missing = () => profileBlock ?? NextResponse.json({ success: false, error: "게시물을 찾을 수 없습니다." }, { status: 404 });
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;
    const { id: postId } = await params;

    // 프로필 설정을 마친 회원만 새로 누를 수 있다. 이미 누른 좋아요는 언제든 취소할 수 있다.
    const profile = await getProfileStatus(userId);
    profileBlock = profileStatusResponse(profile);
    if (profileBlock && profile.kind === "missing") return profileBlock;
    const likeQuery = { where: { userId_postId: { userId, postId } }, select: { id: true } } as const;
    if (profileBlock) {
      if (!await prisma.oOTDLike.findUnique(likeQuery)) return profileBlock;
    } else {
      const activityLimit = (await limitActivity("like", userId)) ?? (await limitActivity("likeOnPost", userId, postId));
      if (activityLimit) return activityLimit;
    }

    const lookup = { where: { id: postId }, select: { userId: true } };
    const post = await prisma.oOTDPost.findUnique(lookup);
    if (!post) return missing();
    const recipientId = post.userId;

    // 중복 충돌 뒤에는 이미 저장된 좋아요를 다시 취소하지 않는다.
    const applyLike = (mode: "toggle" | "ensure" | "read") =>
      writeAsMember({ self: userId, others: [recipientId] }, async (tx) => {
        const current = await tx.oOTDPost.findUnique(lookup);
        if (!current || current.userId !== recipientId) return missing();

        const state = async (liked: boolean) => {
          const likeCount = await tx.oOTDLike.count({ where: { postId } });
          return NextResponse.json({ success: true, data: { postId, liked, likeCount } });
        };
        if (profileBlock) {
          const removed = await tx.oOTDLike.deleteMany({ where: { userId, postId } });
          return removed.count === 0 ? profileBlock : state(false);
        }

        const existing = await tx.oOTDLike.findUnique(likeQuery);
        if (existing) {
          if (mode !== "toggle") return state(true);
          await tx.oOTDLike.delete({ where: { id: existing.id } });
          return state(false);
        }
        if (mode === "read") {
          return NextResponse.json(
            { success: false, error: "좋아요 처리 중 충돌이 발생했습니다. 다시 시도해 주세요." },
            { status: 409 },
          );
        }
        const like = await tx.oOTDLike.create({ data: { userId, postId }, select: { id: true } });
        if (recipientId !== userId) {
          await tx.notification.create({
            data: { recipientId, actorId: userId, postId, type: "LIKE", sourceLikeId: like.id },
          });
        }
        return state(true);
      });

    for (const mode of ["toggle", "ensure"] as const) {
      try {
        return await applyLike(mode);
      } catch (error) {
        if (profileBlock || !isUniqueConflict(error)) throw error;
      }
    }
    return await applyLike("read");
  } catch (error) {
    if (profileBlock && error instanceof MemberWriteError && error.code === "TARGET_GONE") return profileBlock;
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2003" || error.code === "P2025")) return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[ootd like] error:", error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
