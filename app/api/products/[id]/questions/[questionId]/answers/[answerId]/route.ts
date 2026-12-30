import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { isAdmin } from "@/lib/admin";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

function answerQuery(answerId: string) {
  return {
    where: { id: answerId },
    select: { questionId: true, question: { select: { productId: true, userId: true } } },
  } as const;
}

type AnswerTarget = { questionId: string; question: { productId: string; userId: string } } | null;

const missing = () => NextResponse.json({ success: false, error: "답변을 찾을 수 없습니다." }, { status: 404 });

function matchesAnswer(answer: AnswerTarget, questionId: string, productId: string): answer is NonNullable<AnswerTarget> {
  return answer?.questionId === questionId && answer.question.productId === productId;
}

// PATCH: 답변 수정 — admin only
// 보안 게이트: auth(401) → isAdmin(403) → 답변 존재(404) → content 검증(400) → update → revalidate → 200
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string; answerId: string }> },
) {
  try {
    // 1. 인증 게이트 — session.user.id만 신뢰 (body userId 불신)
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // 2. admin 게이트 — 답변 수정은 admin only (소유 기반 허용 금지)
    if (!isAdmin(session.user.email)) {
      return NextResponse.json(
        { success: false, error: "관리자만 답변을 수정할 수 있습니다." },
        { status: 403 },
      );
    }

    // 3. URL params 분해 — body id 불신
    const { id: productId, questionId, answerId } = await params;

    // 4. body JSON 파싱 — 실패 시 400
    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json(
        { success: false, error: "Invalid request body" },
        { status: 400 },
      );
    }
    const body = parsedBody.value;

    // 5. content 검증 — string·trim·≤2000
    const content =
      body !== null && typeof body === "object" && "content" in body
        ? (body as Record<string, unknown>).content
        : undefined;

    if (typeof content !== "string" || content.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "content는 비어있을 수 없습니다." },
        { status: 400 },
      );
    }
    if (content.trim().length > 2000) {
      return NextResponse.json(
        { success: false, error: "content는 2000자 이하여야 합니다." },
        { status: 400 },
      );
    }

    // 6. 답변 존재 확인 + 경로 정합 검증 (answerId→questionId, question→productId 부모 체인)
    const query = answerQuery(answerId);
    const existing = await prisma.answer.findUnique(query);
    if (!matchesAnswer(existing, questionId, productId)) return missing();
    const updated = await writeAsMember({
      self: session.user.id,
      others: [existing.question.userId],
    }, async (tx) => {
      const current = await tx.answer.findUnique(query);
      if (!matchesAnswer(current, questionId, productId) || existing.question.userId !== current.question.userId) return null;
      return tx.answer.update({
        where: { id: answerId },
        data: { content: content.trim() },
      });
    });
    if (!updated) return missing();

    // 8. 캐시 무효화 — 상품 상세 페이지
    revalidatePath(`/product/${productId}`);

    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[answers PATCH] error:", error);
    return NextResponse.json(
      { success: false, error: "답변 처리 중 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}

// DELETE: 답변 삭제 — admin only
// 보안 게이트: auth(401) → isAdmin(403) → 답변 존재(404) → delete → revalidate → 200
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string; answerId: string }> },
) {
  try {
    // 1. 인증 게이트 — session.user.id만 신뢰
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // 2. admin 게이트 — 답변 삭제는 admin only
    if (!isAdmin(session.user.email)) {
      return NextResponse.json(
        { success: false, error: "관리자만 답변을 삭제할 수 있습니다." },
        { status: 403 },
      );
    }

    // 3. URL params 분해 — body id 불신
    const { id: productId, questionId, answerId } = await params;

    // 4. 답변 존재 확인 + 경로 정합 검증 (answerId→questionId, question→productId 부모 체인)
    const query = answerQuery(answerId);
    const existing = await prisma.answer.findUnique(query);
    if (!matchesAnswer(existing, questionId, productId)) return missing();
    const deleted = await writeAsMember({
      self: session.user.id,
      others: [existing.question.userId],
    }, async (tx) => {
      const current = await tx.answer.findUnique(query);
      if (!matchesAnswer(current, questionId, productId) || existing.question.userId !== current.question.userId) return null;
      await tx.answer.delete({ where: { id: answerId } });
      return true;
    });
    if (!deleted) return missing();

    // 6. 캐시 무효화 — 상품 상세 페이지
    revalidatePath(`/product/${productId}`);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[answers DELETE] error:", error);
    return NextResponse.json(
      { success: false, error: "답변 처리 중 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
