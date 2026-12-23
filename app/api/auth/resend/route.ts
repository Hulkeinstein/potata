import { NextRequest, NextResponse } from "next/server";
import { sendVerificationEmail } from "@/lib/email";
import {
  generateVerificationCode,
  MAX_VERIFICATION_ATTEMPTS,
  normalizeEmail,
  VERIFICATION_EXPIRY_MS,
} from "@/lib/auth";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { isLegalSignupReady } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import type { ResendVerificationRequest } from "@/types";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";
import { readSignupPendingId, SIGNUP_PENDING_COOKIE, SIGNUP_PENDING_TTL_MS } from "@/lib/signup-pending";

const RESEND_WINDOW_MS = 10 * 60 * 1000;
const RESEND_LIMIT_PER_EMAIL = 3;
const RESEND_LIMIT_PER_IP = 20;

function rateLimited() {
  return NextResponse.json(
    { success: false, error: "요청이 너무 잦습니다. 잠시 후 다시 시도해주세요." },
    { status: 429 }
  );
}

function attemptsUsedUp() {
  return NextResponse.json(
    { success: false, error: "인증 시도 횟수를 초과했습니다. 다시 회원가입을 시도해주세요.", tooManyAttempts: true },
    { status: 429 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const parsedBody = await readJsonBody<Partial<ResendVerificationRequest>>(req);
    if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
    const body = parsedBody.value;
    const email = normalizeEmail(body.email ?? "");

    if (!email) {
      return NextResponse.json(
        { success: false, error: "이메일을 입력해주세요." },
        { status: 400 }
      );
    }

    if (!isLegalSignupReady()) {
      return NextResponse.json({ success: false, error: "회원가입 준비가 완료되지 않았습니다." }, { status: 503 });
    }

    // 재발송은 곧바로 메일 발송으로 이어진다 — 발신지당·주소당 횟수를 제한한다.
    if (!(await consumeRateLimit(`resend:ip:${clientIp(req)}`, RESEND_LIMIT_PER_IP, RESEND_WINDOW_MS))) {
      return rateLimited();
    }

    // 가입을 시작한 브라우저의 대기 기록만 이어서 처리한다.
    const pendingId = readSignupPendingId(req.cookies.get(SIGNUP_PENDING_COOKIE)?.value);
    const [user, entry] = pendingId
      ? await Promise.all([
          prisma.user.findUnique({ where: { email } }),
          prisma.verificationCode.findFirst({ where: { id: pendingId, email } }),
        ])
      : [null, null];

    // 비밀번호는 인증 대기 기록(VerificationCode)에만 있다 — 대기 기록이 없으면 재발송 대상이 아님(OAuth 전용 유저 포함)
    if (!user || user.emailVerified || !entry || entry.createdAt.getTime() + SIGNUP_PENDING_TTL_MS <= Date.now()) {
      return NextResponse.json(
        { success: false, error: "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." },
        { status: 404 }
      );
    }

    if (entry.attempts >= MAX_VERIFICATION_ATTEMPTS) return attemptsUsedUp();

    // 주소당 횟수는 자기 대기 기록이 확인된 요청만 쓴다.
    if (!(await consumeRateLimit(`resend:email:${email}`, RESEND_LIMIT_PER_EMAIL, RESEND_WINDOW_MS))) {
      return rateLimited();
    }

    const newCode = generateVerificationCode();
    const expiresAt = new Date(Date.now() + VERIFICATION_EXPIRY_MS);

    // 같은 기록의 번호만 바꾼다. 확인 횟수(attempts)는 이어진다.
    const renewed = await prisma.verificationCode.updateMany({
      where: { id: entry.id, attempts: { lt: MAX_VERIFICATION_ATTEMPTS } },
      data: { code: newCode, expiresAt },
    });
    if (renewed.count !== 1) return attemptsUsedUp();

    const emailResult = await sendVerificationEmail(email, user.name, newCode);
    if (!emailResult.success) {
      // 발송 실패 원문(설정 힌트·Resend 오류, sandbox 에선 소유자 이메일)은 응답에도 로그에도 싣지 않는다 — 로그는 사유 코드만
      logServerError("[resend] Failed to send email:", emailResult.error);
      return NextResponse.json(
        {
          success: false,
          error: "이메일 재발송에 실패했습니다. 다시 시도해주세요.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "인증 코드가 재발송되었습니다.",
      ...(process.env.NODE_ENV === "development" && { devCode: newCode }),
    });
  } catch (error) {
    logServerError("[resend] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}
