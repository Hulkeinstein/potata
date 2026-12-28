// @vitest-environment node
import { render } from "@react-email/render";
import { expect, it } from "vitest";
import { PasswordChangedEmail } from "./PasswordChangedEmail";
import { PasswordResetEmail } from "./PasswordResetEmail";

const LINK = `https://potata.example/reset-password#token=user_1-a.1798500000.${"0a".repeat(32)}`;
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href);

it("puts the reset link in the button and in the text, unchanged, in both languages", async () => {
  const html = await render(PasswordResetEmail({ link: LINK }));
  expect(hrefs(html).length).toBeGreaterThan(0);
  expect(new Set(hrefs(html))).toEqual(new Set([LINK]));
  expect(html.replace(/<a [^>]*>/g, "")).toContain(LINK);
  for (const text of ["새 비밀번호 정하기", "30분", "요청하지 않았다면", "Choose a new password", "30 minutes", "did not ask"]) expect(html).toContain(text);
});

it("tells the member what changed and how to get the account back, in both languages", async () => {
  const link = "https://potata.example/forgot-password";
  const html = await render(PasswordChangedEmail({ recoveryLink: link }));
  expect(new Set(hrefs(html))).toEqual(new Set([link]));
  for (const text of ["비밀번호가 바뀌었습니다", "모든 기기에서 로그아웃", "Your password was changed", "signed out on every device"]) expect(html).toContain(text);
});
