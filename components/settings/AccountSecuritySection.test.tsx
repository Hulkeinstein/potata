import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountTranslations } from "@/lib/i18n/account-messages";
import { AccountSecuritySection } from "./AccountSecuritySection";

const { calls, signIn, signOut, language } = vi.hoisted(() => ({ calls: [] as string[], signIn: vi.fn(), signOut: vi.fn(), language: { locale: "ko" } }));
vi.mock("next-auth/react", () => ({ signIn, signOut }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: (path: string) => calls.push(`go ${path}`) }) }));
vi.mock("@/store/cart-store", () => ({ clearCartForSignOut: () => calls.push("clear cart") }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));

const PASSWORD_PATH = "/api/users/me/password";
const REVOKE_PATH = "/api/users/me/sessions/revoke";
const SIGNED_OUT = ["clear cart", "sign out", "go /login"];
const request = vi.fn();
const answer = (status: number, body: object) => ({ ok: status < 400, status, json: async () => body });
let post: () => Promise<unknown>;

async function open(state: object = {}) {
  const data = { email: "a@example.test", hasPassword: true, googleConfirmed: false, googleAvailable: true, ...state };
  request.mockImplementation((path: string) => (path === "/api/users/me/security" ? Promise.resolve(answer(200, { success: true, data })) : post()));
  render(<AccountSecuritySection />);
  await screen.findByText(/a@example\.test/);
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sent = () => request.mock.calls.slice(1).map(([path, init]) => [path, JSON.parse(init.body)]);
function fillNew(value = "new-password") {
  type("새 비밀번호", value);
  type("새 비밀번호 확인", value);
}
const buttons = () => screen.getAllByRole("button").map(({ textContent }) => textContent);

beforeEach(() => {
  calls.length = 0;
  language.locale = "ko";
  request.mockReset();
  post = async () => answer(200, { success: true });
  signIn.mockReset();
  signOut.mockReset().mockImplementation(async () => { calls.push("sign out"); });
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

describe("AccountSecuritySection", () => {
  const all = ["Google로 확인", "비밀번호 변경", "모든 기기에서 로그아웃"];
  const remove = "예전 비밀번호를 지우고 모든 기기에서 로그아웃";
  it.each([
    [{ hasPassword: true, googleConfirmed: false }, all],
    [{ hasPassword: true, googleConfirmed: true }, [...all, remove]],
    [{ hasPassword: true, googleConfirmed: true, googleAvailable: false }, ["비밀번호 변경", "모든 기기에서 로그아웃"]],
    [{ hasPassword: false, googleConfirmed: false }, ["Google로 확인", "비밀번호 만들기", "모든 기기에서 로그아웃"]],
    [{ hasPassword: false, googleConfirmed: false, googleAvailable: false }, ["모든 기기에서 로그아웃"]],
    [{ hasPassword: false, googleConfirmed: true }, ["Google로 확인", "비밀번호 만들기", "모든 기기에서 로그아웃"]],
  ])("offers what this member can do (%j)", async (state, expected) => {
    await open(state);
    expect(buttons()).toEqual(expected);
    expect(Boolean(screen.queryByLabelText("현재 비밀번호"))).toBe(state.hasPassword);
    expect(screen.getByText(/이 기기를 포함한 모든 기기에서 로그아웃됩니다/)).toBeTruthy();
    expect(sent()).toEqual([]);
    expect(signIn).not.toHaveBeenCalled();
  });

  it("changes the password with the current one, then leaves this device too", async () => {
    await open();
    type("현재 비밀번호", "old-password");
    fillNew();
    press("비밀번호 변경");
    press("비밀번호 변경");
    await waitFor(() => expect(calls).toEqual(SIGNED_OUT));
    expect(sent()).toEqual([[PASSWORD_PATH, { email: "a@example.test", method: "password", currentPassword: "old-password", newPassword: "new-password" }]]);
  });

  it.each([true, false])("sets a password after a Google confirmation (has password: %s)", async (hasPassword) => {
    await open({ hasPassword, googleConfirmed: true });
    if (hasPassword) type("현재 비밀번호", "filled-by-browser");
    fillNew();
    press(hasPassword ? "비밀번호 변경" : "비밀번호 만들기");
    await waitFor(() => expect(calls).toEqual(SIGNED_OUT));
    expect(sent()).toEqual([[PASSWORD_PATH, { email: "a@example.test", method: "google", newPassword: "new-password" }]]);
  });

  it("signs out everywhere and still goes to the sign-in page when local sign-out fails", async () => {
    signOut.mockRejectedValue(new Error("offline"));
    await open();
    press("모든 기기에서 로그아웃");
    expect(screen.getByText("현재 비밀번호를 입력해 주세요.")).toBeTruthy();
    expect(sent()).toEqual([]);
    type("현재 비밀번호", "old-password");
    press("모든 기기에서 로그아웃");
    await waitFor(() => expect(calls).toEqual(["clear cart", "go /login"]));
    expect(sent()).toEqual([[REVOKE_PATH, { email: "a@example.test", method: "password", currentPassword: "old-password" }]]);
  });

  it("removes the old password only from its own button, with the result written next to it", async () => {
    await open({ googleConfirmed: true });
    expect(screen.getByText("비밀번호 로그인이 꺼지고 다음부터 Google로 로그인합니다.")).toBeTruthy();
    press("모든 기기에서 로그아웃");
    expect(sent()).toEqual([]);
    press(remove);
    await waitFor(() => expect(calls).toEqual(SIGNED_OUT));
    expect(sent()).toEqual([[REVOKE_PATH, { email: "a@example.test", method: "google" }]]);
  });

  it("warns a member who could not sign in again", async () => {
    const warning = /이메일 재설정이나 가입이 열려 있을 때만 다시 로그인할 수 있습니다/;
    await open({ hasPassword: false, googleAvailable: false });
    expect(screen.getByText(warning)).toBeTruthy();
    press("모든 기기에서 로그아웃");
    await waitFor(() => expect(sent()).toEqual([[REVOKE_PATH, { email: "a@example.test", method: "google" }]]));
  });

  it.each([
    ["short", "short", "비밀번호는 8자 이상이어야 합니다."],
    ["x".repeat(73), "x".repeat(73), "비밀번호가 너무 깁니다. 더 짧게 입력해주세요."],
    ["new-password", "other-password", "비밀번호가 일치하지 않습니다."],
    ["new-password", "new-password", "현재 비밀번호를 입력하거나 Google로 확인해 주세요."],
  ])("checks the form before sending (%#)", async (first, second, text) => {
    await open();
    type("새 비밀번호", first);
    type("새 비밀번호 확인", second);
    press("비밀번호 변경");
    expect(screen.getByText(text)).toBeTruthy();
    expect(sent()).toEqual([]);
  });

  it("does not mention Google to a member who cannot use it", async () => {
    await open({ googleAvailable: false });
    fillNew();
    press("비밀번호 변경");
    expect(screen.getByText("현재 비밀번호를 입력해 주세요.")).toBeTruthy();
    expect(sent()).toEqual([]);
  });

  it.each([
    [400, "PASSWORD_SAME", "지금과 다른 비밀번호를 입력해 주세요.", false],
    [403, "WRONG_PASSWORD", "현재 비밀번호가 올바르지 않습니다.", false],
    [429, "CONFIRM_LIMIT", "비밀번호 확인 횟수를 넘었습니다. 다시 로그인한 뒤 시도해 주세요.", false],
    [401, "NOT_SIGNED_IN", "다시 로그인해 주세요.", true],
    [409, "ACCOUNT_CHANGED", "계정 정보가 방금 바뀌었습니다. 다시 로그인해 주세요.", true],
    [500, undefined, "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.", false],
  ])("explains %s %s and keeps the cart and the sign-in", async (status, code, text, login) => {
    post = async () => answer(status, { success: false, code });
    await open();
    type("현재 비밀번호", "old-password");
    fillNew();
    press("비밀번호 변경");
    expect(await screen.findByText(new RegExp(text))).toBeTruthy();
    expect(Boolean(screen.queryByRole("link", { name: "로그인" }))).toBe(login);
    expect(screen.getByRole("button", { name: "Google로 확인" }).hasAttribute("disabled")).toBe(false);
    expect(calls).toEqual([]);
  });

  it("keeps everything when the request cannot be sent", async () => {
    post = async () => { throw new TypeError("offline"); };
    await open({ hasPassword: false });
    press("모든 기기에서 로그아웃");
    expect(await screen.findByText("처리하지 못했습니다. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it("asks again when the Google confirmation has expired", async () => {
    post = async () => answer(403, { success: false, code: "GOOGLE_CONFIRM_REQUIRED" });
    await open({ googleConfirmed: true });
    press(remove);
    expect(await screen.findByText("Google로 다시 확인해 주세요.")).toBeTruthy();
    expect(screen.queryByText("Google 확인 완료")).toBeNull();
    expect(screen.queryByRole("button", { name: remove })).toBeNull();
  });

  it("sends the member to Google without the email in the address", async () => {
    await open();
    press("Google로 확인");
    expect(signIn).toHaveBeenCalledExactlyOnceWith("google", { redirectTo: "/mypage/settings#account-security" }, { prompt: "login", max_age: "0" });
  });

  it("explains a failed load", async () => {
    request.mockResolvedValue(answer(401, { success: false, code: "NOT_SIGNED_IN" }));
    render(<AccountSecuritySection />);
    expect((await screen.findByRole("link", { name: "로그인" })).getAttribute("href")).toBe("/login?callbackUrl=/mypage/settings");
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("has an English text for every message", async () => {
    const source = readFileSync("components/settings/AccountSecuritySection.tsx", "utf8").replace(/^\s*\/\/.*$/gm, "");
    const texts = [...source.matchAll(/"([^"]*[가-힣][^"]*)"/g)].map(([, text]) => text);
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) expect(accountTranslations[text], text).toBeTruthy();
    language.locale = "en";
    await open({ googleConfirmed: true });
    expect(document.body.textContent).not.toMatch(/[가-힣]/);
  });
});
