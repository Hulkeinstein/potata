import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { sendVerificationEmail } from "@/lib/email";
import {
  generateVerificationCode,
  isValidEmail,
  VERIFICATION_EXPIRY_MS,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
} from "@/lib/auth";
import { DEFAULT_MEMBER_NAME } from "@/lib/auth-constants";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { isLegalSignupReady } from "@/lib/onboarding";
import { PASSWORD_HASH_COST } from "@/lib/password";
import { findPasswordProblem } from "@/lib/password-policy";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import type { SignupRequest } from "@/types";
import { isJsonRequest, readJsonBody, requestBodyErrorResponse } from "@/lib/request-body";
import { logServerError } from "@/lib/server-log";
import {
  createSignupPendingToken,
  SIGNUP_PENDING_COOKIE,
  SIGNUP_PENDING_TTL_MS,
  signupPendingCookieOptions,
} from "@/lib/signup-pending";

const SIGNUP_WINDOW_MS = 10 * 60 * 1000;
const SIGNUP_LIMIT_PER_EMAIL = 5;
const SIGNUP_LIMIT_PER_IP = 20;

export async function POST(req: NextRequest) {
  try {
    // 이 응답은 브라우저에 대기 표식을 남기므로 앱 화면이 보내는 JSON 요청만 받는다.
    if (!isJsonRequest(req)) return requestBodyErrorResponse("invalid");
    const parsedBody = await readJsonBody<Partial<SignupRequest>>(req);
    if (!parsedBody.ok) return requestBodyErrorResponse(parsedBody.error);
    const body = parsedBody.value;
    const email = normalizeEmail(body.email ?? "");
    // 로그인이 입력값을 그대로 비교하므로 여기서도 다듬지 않는다.
    const password = body.password ?? "";
    const name = DEFAULT_MEMBER_NAME;

    if (!isLegalSignupReady()) {
      return NextResponse.json({ success: false, error: "회원가입 준비가 완료되지 않았습니다." }, { status: 503 });
    }
    if (!email || !password.trim()) {
      return NextResponse.json(
        { success: false, error: "이메일과 비밀번호를 모두 입력해주세요." },
        { status: 400 }
      );
    }

    // 인증메일은 실제로 발송되므로(비용·수신자 피해) 주소당·발신지당 횟수를 제한한다.
    if (
      // IP 를 먼저 본다 — IP 한도를 넘은 발신지가 새 이메일마다 email 버킷(DB 행)을 만들지 못하게 한다.
      !(await consumeRateLimit(`signup:ip:${clientIp(req)}`, SIGNUP_LIMIT_PER_IP, SIGNUP_WINDOW_MS)) ||
      !(await consumeRateLimit(`signup:email:${email}`, SIGNUP_LIMIT_PER_EMAIL, SIGNUP_WINDOW_MS))
    ) {
      return NextResponse.json(
        { success: false, error: "요청이 너무 잦습니다. 잠시 후 다시 시도해주세요." },
        { status: 429 }
      );
    }

    if (!isValidEmail(email)) {
      return NextResponse.json(
        { success: false, error: "올바른 이메일 형식을 입력해주세요." },
        { status: 400 }
      );
    }

    const passwordProblem = findPasswordProblem(password);
    if (passwordProblem) {
      const error = passwordProblem === "short"
        ? `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.`
        : "비밀번호가 너무 깁니다. 더 짧게 입력해주세요.";
      return NextResponse.json({ success: false, error }, { status: 400 });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser?.emailVerified) {
      return NextResponse.json(
        { success: false, error: "이미 가입된 이메일입니다. 로그인해주세요." },
        { status: 409 }
      );
    }

    const code = generateVerificationCode();
    const expiresAt = new Date(Date.now() + VERIFICATION_EXPIRY_MS);
    const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_COST);

    const [, , entry] = await prisma.$transaction([
      prisma.user.upsert({
        where: { email },
        // passwordHash는 User가 아니라 VerificationCode에만 둔다. 인증 전 계정에 비밀번호를
        // 심어두면, 그 이메일 주인이 나중에 Google로 로그인해 emailVerified가 true가 되는 순간
        // 남의 비밀번호로 로그인할 수 있게 된다(계정 탈취). 인증 성공 시 verify가 심는다.
        // 기존 계정은 그대로 둔다 — 위에서 확인한 뒤 다른 경로로 인증됐을 수 있다.
        // 빈 객체로 두면 조회와 생성이 나뉘어 동시 가입이 충돌하므로 같은 값을 다시 쓴다.
        update: { email },
        create: {
          email,
          name,
          emailVerified: false,
        },
      }),
      // 유효한 대기 기록은 같은 이메일이라도 남긴다 — 가입을 시작한 브라우저마다 자기 기록을 이어서 쓴다.
      prisma.verificationCode.deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - SIGNUP_PENDING_TTL_MS) } },
      }),
      prisma.verificationCode.create({
        data: {
          email,
          name,
          passwordHash,
          code,
          expiresAt,
        },
      }),
    ]);

    const emailResult = await sendVerificationEmail(email, code);
    if (!emailResult.success) {
      // 발송 실패 원문(설정 힌트·Resend 오류, sandbox 에선 소유자 이메일)은 응답에도 로그에도 싣지 않는다 — 로그는 사유 코드만
      logServerError("[signup] Failed to send email:", emailResult.error);
      return NextResponse.json(
        { success: false, error: "이메일 발송에 실패했습니다. 잠시 후 다시 시도해주세요." },
        { status: 500 }
      );
    }

    const response = NextResponse.json({
      success: true,
      message: "인증 코드가 발송되었습니다. 이메일을 확인해주세요.",
      ...(process.env.NODE_ENV === "development" && { devCode: code }),
    });
    response.cookies.set(SIGNUP_PENDING_COOKIE, createSignupPendingToken(entry.id), signupPendingCookieOptions("set"));
    return response;
  } catch (error) {
    // Prisma unique 제약 위반(P2002) — 동시 가입 경쟁 최종 방어
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return NextResponse.json(
        { success: false, error: "이미 사용 중인 이메일입니다." },
        { status: 409 }
      );
    }
    logServerError("[signup] error:", error);
    return NextResponse.json(
      { success: false, error: INTERNAL_ERROR_MESSAGE },
      { status: 500 }
    );
  }
}
