import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { isAdmin } from "@/lib/admin";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

const CONTENT_MAX_LENGTH = 2000;
const missing = () => NextResponse.json({ success: false, error: "질문을 찾을 수 없습니다." }, { status: 404 });

// POST /api/products/[id]/questions/[questionId]/answers — admin only
// 게이트: auth 401 → isAdmin 403 → 질문 존재 404 → content 검증 400 → create → 201
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; questionId: string }> },
) {
  try {
    // 1. 인증 게이트
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // 2. admin 게이트 — 비admin 403 (body 파싱 전에 최상위로 배치)
    if (!isAdmin(session.user.email)) {
      return NextResponse.json(
        { success: false, error: "관리자만 답변할 수 있습니다." },
        { status: 403 },
      );
    }

    // 3. URL params — body productId/questionId 불신
    const { id: productId, questionId } = await params;

    // 4. JSON body 파싱
    const parsedBody = await readJsonBody<unknown>(request);
    if (!parsedBody.ok) {
      if (parsedBody.error === "too_large") return requestBodyErrorResponse("too_large");
      return NextResponse.json(
        { success: false, error: "Invalid request body" },
        { status: 400 },
      );
    }
    const body = parsedBody.value;

    // 5. content 검증
    const { content } = body as Record<string, unknown>;
    if (
      typeof content !== "string" ||
      content.trim().length === 0 ||
      content.trim().length > CONTENT_MAX_LENGTH
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `답변 내용은 1자 이상 ${CONTENT_MAX_LENGTH}자 이하여야 합니다.`,
        },
        { status: 400 },
      );
    }

    // 6. 질문 존재 확인 + URL productId와 실제 리소스 부모 일치 검증
    const query = {
      where: { id: questionId },
      select: { userId: true, productId: true },
    } as const;
    const question = await prisma.question.findUnique(query);
    if (!question || question.productId !== productId) return missing();
    const answer = await writeAsMember({
      self: session.user.id,
      others: [question.userId],
    }, async (tx) => {
      const current = await tx.question.findUnique(query);
      if (!current || current.productId !== productId || current.userId !== question.userId) return null;
      return tx.answer.create({
        data: { questionId, userId: session.user.id, content: content.trim() },
      });
    });
    if (!answer) return missing();

    revalidatePath(`/product/${productId}`);

    return NextResponse.json({ success: true, data: answer }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[answers POST] error:", error);
    return NextResponse.json(
      { success: false, error: "답변 처리 중 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
