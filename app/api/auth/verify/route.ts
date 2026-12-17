import { NextRequest, NextResponse } from "next/server";
import {
  MAX_VERIFICATION_ATTEMPTS,
  normalizeEmail,
  VERIFICATION_CODE_LENGTH,
} from "@/lib/auth";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import type { VerifyEmailRequest } from "@/types";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";

export async function POST(req: NextRequest) {
  try {
    const parsedBody = await readJsonBody<Partial<VerifyEmailRequest>>(req);
    if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
    const body = parsedBody.value;
    const email = normalizeEmail(body.email ?? "");
    const code = body.code?.trim() ?? "";

    if (!email || !code) {
      return NextResponse.json(
        { success: false, error: "이메일과 인증 코드를 입력해주세요." },
        { status: 400 }
      );
    }

    if (code.length !== VERIFICATION_CODE_LENGTH) {
      return NextResponse.json(
        { success: false, error: `${VERIFICATION_CODE_LENGTH}자리 인증 코드를 입력해주세요.` },
        { status: 400 }
      );
    }

    const entry = await prisma.verificationCode.findFirst({
      where: { email },
      orderBy: { createdAt: "desc" },
    });

    if (!entry) {
      return NextResponse.json(
        { success: false, error: "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." },
        { status: 404 }
      );
    }

    if (entry.expiresAt.getTime() <= Date.now()) {
      await prisma.verificationCode.deleteMany({
        where: { email },
      });
      return NextResponse.json(
        { success: false, error: "인증 코드가 만료되었습니다. 재발송을 눌러주세요.", expired: true },
        { status: 410 }
      );
    }

    if (entry.attempts >= MAX_VERIFICATION_ATTEMPTS) {
      await prisma.verificationCode.deleteMany({
        where: { email },
      });
      return NextResponse.json(
        { success: false, error: "인증 시도 횟수를 초과했습니다. 다시 회원가입을 시도해주세요.", tooManyAttempts: true },
        { status: 429 }
      );
    }

    if (entry.code !== code) {
      await prisma.verificationCode.update({
        where: { id: entry.id },
        data: {
          attempts: {
            increment: 1,
          },
        },
      });
      const remaining = MAX_VERIFICATION_ATTEMPTS - (entry.attempts + 1);
      return NextResponse.json(
        {
          success: false,
          error: `인증 코드가 올바르지 않습니다. (남은 시도: ${remaining}회)`,
        },
        { status: 400 }
      );
    }

    const user = await prisma.$transaction(async (tx) => {
      const verifiedUser = await tx.user.upsert({
        where: { email: entry.email },
        update: {
          name: entry.name,
          passwordHash: entry.passwordHash,
          emailVerified: true,
        },
        create: {
          email: entry.email,
          name: entry.name,
          passwordHash: entry.passwordHash,
          emailVerified: true,
        },
      });

      await tx.verificationCode.deleteMany({
        where: { email },
      });

      return verifiedUser;
    });

    // 로그에 이메일 원문을 남기지 않는다 — 로그 열람자에게 가입자 명단이 그대로 노출된다.
    console.log(`[AUTH] User verified: ${user.id}`);

    return NextResponse.json({
      success: true,
      message: "이메일 인증이 완료되었습니다.",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar: user.avatar ?? undefined,
      },
    });
  } catch (error) {
    logServerError("[verify] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}
