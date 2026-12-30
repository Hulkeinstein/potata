import { NextRequest, NextResponse } from "next/server";
import {
  MAX_VERIFICATION_ATTEMPTS,
  normalizeEmail,
  VERIFICATION_CODE_LENGTH,
} from "@/lib/auth";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { isLegalSignupReady } from "@/lib/onboarding";
import { MemberWriteError, memberWriteErrorResponse, writeAsMember } from "@/lib/member-write";
import { prisma } from "@/lib/prisma";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import type { VerifyEmailRequest } from "@/types";
import { readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";
import { readSignupPendingId, SIGNUP_PENDING_COOKIE, SIGNUP_PENDING_TTL_MS, signupPendingCookieOptions } from "@/lib/signup-pending";

const VERIFY_WINDOW_MS = 10 * 60 * 1000;
// 여러 사람이 한 IP를 함께 쓰는 통신사가 있어 넉넉히 둔다. 가입 1건당 한도는 대기 기록의 attempts가 맡는다.
const VERIFY_LIMIT_PER_IP = 60;

function missing() {
  return NextResponse.json(
    { success: false, error: "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." },
    { status: 404 }
  );
}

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

    if (!isLegalSignupReady()) {
      return NextResponse.json({ success: false, error: "회원가입 준비가 완료되지 않았습니다." }, { status: 503 });
    }

    if (!(await consumeRateLimit(`verify:ip:${clientIp(req)}`, VERIFY_LIMIT_PER_IP, VERIFY_WINDOW_MS))) {
      return NextResponse.json(
        { success: false, error: "요청이 너무 잦습니다. 잠시 후 다시 시도해주세요." },
        { status: 429 }
      );
    }

    // 가입을 시작한 브라우저의 대기 기록만 이어서 처리한다.
    const pendingId = readSignupPendingId(req.cookies.get(SIGNUP_PENDING_COOKIE)?.value);
    const entry = pendingId
      ? await prisma.verificationCode.findFirst({ where: { id: pendingId, email } })
      : null;

    const now = new Date();
    const expired = entry !== null && entry.expiresAt <= now;
    const resendable = entry !== null && entry.attempts < MAX_VERIFICATION_ATTEMPTS
      && entry.createdAt.getTime() + SIGNUP_PENDING_TTL_MS > now.getTime();

    if (!entry || (expired && !resendable)) return missing();

    // 만료된 기록은 남긴다 — 같은 브라우저가 재발송으로 이어서 쓴다.
    if (expired) {
      return NextResponse.json(
        { success: false, error: "인증 코드가 만료되었습니다. 재발송을 눌러주세요.", expired: true },
        { status: 410 }
      );
    }

    // 비교하기 전에 횟수를 먼저 쓴다. 조건과 증가가 한 문장이라 동시에 와도 한도를 넘지 않는다.
    const claimed = await prisma.verificationCode.updateMany({
      where: { id: entry.id, attempts: { lt: MAX_VERIFICATION_ATTEMPTS }, expiresAt: { gt: now } },
      data: { attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) {
      // 시도 횟수를 쓰기 전에 탈퇴로 대기 기록이 사라질 수 있다.
      if (!await prisma.verificationCode.findFirst({ where: { id: entry.id, email } })) return missing();
      return NextResponse.json(
        { success: false, error: "인증 시도 횟수를 초과했습니다. 다시 회원가입을 시도해주세요.", tooManyAttempts: true },
        { status: 429 }
      );
    }

    if (entry.code !== code) {
      return NextResponse.json(
        { success: false, error: "인증 코드가 올바르지 않습니다." },
        { status: 400 }
      );
    }

    const applicant = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!applicant) return missing();

    const user = await writeAsMember({ self: applicant.id }, async (tx) => {
      const current = await tx.user.findUnique({ where: { id: applicant.id }, select: { email: true } });
      if (current?.email !== email) return missing();
      // 다른 요청도 시도 횟수를 쓸 수 있으므로 인증할 기록과 비밀번호만 대조한다.
      const pending = await tx.verificationCode.findFirst({ where: { id: entry.id, email } });
      if (!pending || pending.code !== entry.code || pending.passwordHash !== entry.passwordHash) return missing();

      // 아직 인증되지 않은 계정만 확정한다. 이미 인증된 계정의 비밀번호와 이름은 바꾸지 않는다.
      const confirmed = await tx.user.updateMany({
        where: { id: applicant.id, email, emailVerified: false },
        data: { name: entry.name, passwordHash: entry.passwordHash, emailVerified: true },
      });
      if (confirmed.count !== 1) return null;

      await tx.verificationCode.deleteMany({
        where: { email },
      });

      return tx.user.findUniqueOrThrow({ where: { email } });
    });

    if (user instanceof NextResponse) return user;
    if (!user) {
      return NextResponse.json(
        { success: false, error: "이미 가입된 이메일입니다. 로그인해주세요." },
        { status: 409 }
      );
    }

    const response = NextResponse.json({
      success: true,
      message: "이메일 인증이 완료되었습니다.",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar: user.avatar ?? undefined,
      },
    });
    response.cookies.set(SIGNUP_PENDING_COOKIE, "", signupPendingCookieOptions("clear"));
    return response;
  } catch (error) {
    if (error instanceof MemberWriteError && error.code === "MEMBER_GONE") return missing();
    const response = memberWriteErrorResponse(error);
    if (response) return response;
    logServerError("[verify] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}
