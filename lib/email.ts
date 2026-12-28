import "server-only"; // RESEND_API_KEY를 든 모듈 — 클라이언트 번들로 끌려가면 빌드가 실패해야 한다
import type { ReactElement } from "react";
import { Resend } from "resend";
import { PasswordChangedEmail } from "@/emails/PasswordChangedEmail";
import { PasswordResetEmail } from "@/emails/PasswordResetEmail";
import { VerificationEmail } from "@/emails/VerificationEmail";
import { render } from "@react-email/render";

import { logServerError } from "@/lib/server-log";

// 발송 실패 사유는 안전한 상수 코드로만 전달한다. Resend 오류 문장(sandbox에서는 소유자 이메일 포함)과
// 예외 message는 결과에도 로그에도 싣지 않는다(2026-12-16 결정 — 오류 종류·코드만 기록).
export class EmailDeliveryError extends Error {
  override readonly name = "EmailDeliveryError";
  constructor(readonly code: string, readonly statusCode?: number) {
    super(code);
  }
}

export type EmailDeliveryResult =
  | { readonly success: true; readonly messageId?: string }
  | { readonly success: false; readonly error: EmailDeliveryError };

// "RESEND_" + 이름이 server-log의 code 한도(32자) 안에 들어가야 로그에 남는다 — 더 길면 RESEND_ERROR로 묶는다.
const RESEND_NAME_PATTERN = /^[a-z][a-z0-9_]{0,24}$/;

function resendReason(name: unknown): string {
  return typeof name === "string" && RESEND_NAME_PATTERN.test(name) ? `RESEND_${name.toUpperCase()}` : "RESEND_ERROR";
}

function deliveryExtra(error: EmailDeliveryError) {
  return error.statusCode === undefined ? undefined : { statusCode: error.statusCode };
}

function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  return apiKey ? new Resend(apiKey) : null;
}

async function sendEmail(email: string, subject: string, content: () => ReactElement): Promise<EmailDeliveryResult> {
  try {
    if (
      process.env.NODE_ENV === "development" &&
      process.env.EMAIL_DELIVERY_MODE === "preview"
    ) {
      return { success: true, messageId: "local-preview" };
    }

    const sender = process.env.EMAIL_FROM;
    if (process.env.NODE_ENV === "production" && !sender) {
      return { success: false, error: new EmailDeliveryError("EMAIL_FROM_MISSING") };
    }

    const resend = getResendClient();
    if (!resend) {
      return { success: false, error: new EmailDeliveryError("RESEND_API_KEY_MISSING") };
    }

    // 주의: 실제 배포 환경에서는 도메인 인증 후, '인증된 도메인 이메일'로 교체해야 합니다.
    // 샌드박스 상태(테스트용)에서는 onboarding@resend.dev 에서 본인 이메일로만 발송 가능합니다.
    const htmlContent = await render(content());

    const { data, error } = await resend.emails.send({
      from: sender ?? "onboarding@resend.dev",
      to: [email],
      subject,
      html: htmlContent,
    });

    if (error) {
      const statusCode = (error as { statusCode?: unknown }).statusCode;
      const failure = new EmailDeliveryError(resendReason(error.name), typeof statusCode === "number" ? statusCode : undefined);
      logServerError("[Email Sending Error]", failure, deliveryExtra(failure));
      return { success: false, error: failure };
    }

    return { success: true, messageId: data?.id };
  } catch (error) {
    logServerError("[Email Exception]", error);
    return { success: false, error: new EmailDeliveryError("EMAIL_EXCEPTION") };
  }
}

export function sendVerificationEmail(email: string, code: string): Promise<EmailDeliveryResult> {
  return sendEmail(email, "Potata 플랫폼 이메일 인증 코드가 도착했습니다", () => VerificationEmail({ code }));
}

export function sendPasswordResetEmail(email: string, link: string): Promise<EmailDeliveryResult> {
  return sendEmail(email, "Potata 비밀번호 재설정 / Reset your password", () => PasswordResetEmail({ link }));
}

export function sendPasswordChangedEmail(email: string, recoveryLink: string): Promise<EmailDeliveryResult> {
  return sendEmail(email, "Potata 비밀번호가 바뀌었습니다 / Your password was changed", () => PasswordChangedEmail({ recoveryLink }));
}
