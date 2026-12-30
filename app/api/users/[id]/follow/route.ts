import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { MemberWriteError, memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { getProfileStatus, profileStatusResponse } from "@/lib/onboarding-gate";
import { limitActivity } from "@/lib/activity-limit";
import { logServerError } from "@/lib/server-log";

// POST: 팔로우/언팔로우 멱등 토글 (like 패턴 복제)
// [id] = 팔로우 대상(target) userId — follower는 session에서만 취득(IDOR 방어)
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let profileBlock: NextResponse | null = null;
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    // follower는 반드시 session에서만 — body/param에서 읽으면 IDOR
    const followerId = session.user.id;
    const { id: targetId } = await params;

    // 프로필 설정을 마친 회원만 새로 팔로우할 수 있다. 이미 한 팔로우는 언제든 취소할 수 있다.
    const profile = await getProfileStatus(followerId);
    profileBlock = profileStatusResponse(profile);
    if (profileBlock && profile.kind === "missing") return profileBlock;
    const pair = { followerId, followingId: targetId };
    const query = { where: { followerId_followingId: pair }, select: { id: true } } as const;
    if (profileBlock && !await prisma.follow.findUnique(query)) return profileBlock;

    // self-follow 차단
    if (!profileBlock && followerId === targetId) {
      return NextResponse.json(
        { success: false, error: "자기 자신을 팔로우할 수 없습니다." },
        { status: 400 }
      );
    }

    // 대상 유저 존재 확인
    const targetUser = await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true },
    });
    if (!targetUser) {
      return profileBlock ?? NextResponse.json(
        { success: false, error: "사용자를 찾을 수 없습니다." },
        { status: 404 }
      );
    }
    const members = { self: followerId, others: [targetUser.id] };
    if (profileBlock) {
      const forbidden = profileBlock;
      return await writeAsMember(members, async (tx) => {
        const removed = await tx.follow.deleteMany({ where: pair });
        if (removed.count === 0) return forbidden;
        const followerCount = await tx.follow.count({ where: { followingId: targetId } });
        return NextResponse.json({ success: true, data: { targetUserId: targetId, following: false, followerCount } });
      });
    }

    const activityLimit = (await limitActivity("follow", followerId)) ?? (await limitActivity("followOnUser", followerId, targetId));
    if (activityLimit) return activityLimit;

    const state = await writeAsMember(members, async (tx) => {
      const existing = await tx.follow.findUnique(query);

      if (existing) {
        await tx.follow.deleteMany({ where: pair });
      } else {
        const created = await tx.follow.createMany({ data: [pair], skipDuplicates: true });
        if (created.count === 1) {
          const follow = await tx.follow.findUnique(query);
          if (follow) {
            await tx.notification.create({
              data: { recipientId: targetId, actorId: followerId, type: "FOLLOW", sourceFollowId: follow.id },
            });
          }
        }
      }

      const [committedFollow, followerCount] = await Promise.all([
        tx.follow.findUnique(query),
        tx.follow.count({ where: { followingId: targetId } }),
      ]);
      return { following: committedFollow !== null, followerCount };
    });

    return NextResponse.json(
      { success: true, data: { targetUserId: targetId, ...state } },
      { status: 200 }
    );
  } catch (error) {
    if (profileBlock && error instanceof MemberWriteError && error.code === "TARGET_GONE") return profileBlock;
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[follow toggle] error:", error);
    return NextResponse.json(
      { success: false, error: "팔로우 상태를 변경하지 못했습니다." },
      { status: 500 }
    );
  }
}
