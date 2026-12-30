import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { Footer } from "./Footer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Footer 저작권 연도", () => {
  it.each([
    ["2026-12-31T23:59:59Z", "© 2026 POTATA."],
    ["2027-01-01T00:00:00Z", "© 2027 POTATA."],
  ])("%s에는 그해를 보여 준다", (now, expected) => {
    vi.useFakeTimers({ now: new Date(now) });
    render(<LanguageProvider initialLocale="en"><Footer /></LanguageProvider>);
    expect(screen.getByText((text) => text.startsWith(expected))).toBeTruthy();
  });
});
