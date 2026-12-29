import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SettingsPage from "./page";

vi.mock("next-auth/react", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/store/cart-store", () => ({ clearCartForSignOut: vi.fn() }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: "ko" }) }));
vi.mock("@/components/settings/UserSettingsForm", () => ({ UserSettingsForm: () => null }));

afterEach(() => vi.unstubAllGlobals());

it("shows account security where #account-security points, before and after it loads", async () => {
  const data = { email: "a@example.test", hasPassword: true, googleConfirmed: false, googleAvailable: true };
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })));
  render(<SettingsPage />);
  const place = () => document.getElementById("account-security");
  expect(place()?.textContent).toContain("계정 보안");
  await waitFor(() => expect(place()?.textContent).toContain("a@example.test"));
  expect(screen.getByRole("button", { name: "모든 기기에서 로그아웃" })).toBeTruthy();
});
