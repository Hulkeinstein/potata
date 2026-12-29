import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authMessages } from "@/lib/i18n/auth-messages";
import ResetPasswordPage from "./page";

const { signIn, signOut, language } = vi.hoisted(() => ({ signIn: vi.fn(), signOut: vi.fn(), language: { locale: "ko" as "ko" | "en" } }));
vi.mock("next-auth/react", () => ({ signIn, signOut }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));

const request = vi.fn();
const answer = (status: number, code?: string) => ({ ok: status < 400, status, json: async () => ({ success: status < 400, code }) });
const t = () => authMessages[language.locale];
const open = (hash = "#token=abc") => {
  window.history.replaceState(null, "", `/reset-password${hash}`);
  return render(<StrictMode><ResetPasswordPage /></StrictMode>);
};
function fill(value = "new-password", repeated = value) {
  fireEvent.change(screen.getByLabelText(t().newPassword), { target: { value } });
  fireEvent.change(screen.getByLabelText(t().repeatPassword), { target: { value: repeated } });
  fireEvent.click(screen.getByRole("button", { name: t().resetSave }));
}
const sent = () => request.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)]);
const PATH = "/api/auth/password-reset/confirm";

beforeEach(() => {
  language.locale = "ko";
  request.mockReset().mockResolvedValue(answer(200));
  vi.stubGlobal("fetch", request);
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("opening the link", () => {
  it("preserves the current history state first and clears it on the next turn", () => {
    const state = { page: "reset" };
    window.history.replaceState(state, "", "/reset-password#token=abc");
    const replace = vi.spyOn(window.history, "replaceState");
    vi.useFakeTimers();
    try {
      render(<StrictMode><ResetPasswordPage /></StrictMode>);
      expect(replace).toHaveBeenCalledExactlyOnceWith(state, "", "/reset-password");
      vi.runOnlyPendingTimers();
      expect(replace).toHaveBeenNthCalledWith(2, null, "", "/reset-password");
    } finally {
      vi.useRealTimers();
      replace.mockRestore();
    }
  });

  it("takes the value out of the address and keeps it on the screen only", async () => {
    open();
    expect(window.location.href).not.toContain("token");
    expect(screen.getByLabelText(t().newPassword)).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(window.location.pathname + window.location.hash).toBe("/reset-password");
    expect(document.body.innerHTML).not.toContain("abc");
    expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, ""]);
    expect(request).not.toHaveBeenCalled();
  });

  it.each(["", "#other", "#token"])("asks to open the link again without a value (%j)", (hash) => {
    open(hash);
    expect(screen.getByText(t().resetOpenLink)).toBeTruthy();
    expect(screen.getByRole("link", { name: t().resetAgain }).getAttribute("href")).toBe("/forgot-password");
    expect(screen.queryByLabelText(t().newPassword)).toBeNull();
  });

  it("reads another link opened on the same screen", async () => {
    open("");
    act(() => {
      window.history.replaceState(null, "", "/reset-password#token=second");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.href).not.toContain("token");
    fill();
    await waitFor(() => expect(sent()).toEqual([[PATH, { token: "second", newPassword: "new-password" }]]));
  });
});

describe.each(["ko", "en"] as const)("saving (%s)", (locale) => {
  beforeEach(() => { language.locale = locale; });

  it("saves once and shows the way to sign in, without signing in or out", async () => {
    open();
    fill();
    fireEvent.click(screen.getByRole("button", { name: t().resetSave }));
    expect(await screen.findByText(t().resetDone)).toBeTruthy();
    expect(screen.getByRole("link", { name: t().login }).getAttribute("href")).toBe("/login");
    expect(sent()).toEqual([[PATH, { token: "abc", newPassword: "new-password" }]]);
    expect(request.mock.calls[0]![1]).toMatchObject({ method: "POST", headers: { "content-type": "application/json" } });
    expect(screen.queryByLabelText(t().newPassword)).toBeNull();
    expect([signIn.mock.calls, signOut.mock.calls]).toEqual([[], []]);
  });

  it("checks the form before sending", () => {
    open();
    fill("short");
    expect(screen.getByText(t().shortPassword.replace("{count}", "8"))).toBeTruthy();
    fill("x".repeat(73));
    expect(screen.getByText(t().longPassword)).toBeTruthy();
    fill("new-password", "other-password");
    expect(screen.getByText(t().mismatch)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    [400, "PASSWORD_SAME", "samePassword"], [429, "RESET_LIMIT", "rateLimited"], [503, "RESET_UNAVAILABLE", "forgotEmailSoon"], [500, undefined, "tryAgain"],
  ] as const)("keeps the link after %s %s", async (status, code, text) => {
    request.mockResolvedValueOnce(answer(status, code));
    open();
    fill();
    expect(await screen.findByText(t()[text])).toBeTruthy();
    expect(screen.queryByRole("link", { name: t().forgotPassword })?.getAttribute("href")).toBe(status === 503 ? "/forgot-password" : undefined);
    fill();
    expect(await screen.findByText(t().resetDone)).toBeTruthy();
    expect(sent().map(([, body]) => body.token)).toEqual(["abc", "abc"]);
  });

  it("keeps the link when the request cannot be sent", async () => {
    request.mockRejectedValueOnce(new TypeError("offline"));
    open();
    fill();
    expect(await screen.findByText(t().connection)).toBeTruthy();
    expect(screen.getByLabelText(t().newPassword)).toBeTruthy();
  });

  it("drops a link that can no longer be used", async () => {
    request.mockResolvedValue(answer(400, "RESET_LINK_INVALID"));
    open();
    fill();
    expect(await screen.findByText(t().resetExpired)).toBeTruthy();
    expect(screen.queryByLabelText(t().newPassword)).toBeNull();
    expect(screen.getByRole("link", { name: t().resetAgain }).getAttribute("href")).toBe("/forgot-password");
  });
});
