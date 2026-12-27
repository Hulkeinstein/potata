import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: "ko" }) }));
const reloadPage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reload-page", () => ({ reloadPage }));

import CustomerError from "./error";
import GlobalError from "./global-error";

const serverError = () => Object.assign(new Error("Key (email)=(owner@potata.example) private"), { digest: "2338101645" });

describe("customer error boundaries", () => {
  it("app/error shows the digest outside development without the error message", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<CustomerError error={serverError()} reset={vi.fn()} />);
    expect(screen.getByText(/2338101645/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("owner@potata.example");
  });

  it("app/error의 다시 시도는 화면을 새로고침한다", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    render(<CustomerError error={serverError()} reset={reset} />);
    expect(reloadPage).not.toHaveBeenCalled();
    screen.getByRole("button", { name: /다시 시도/ }).click();
    expect(reloadPage).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /로그인/ })).toBeNull();
  });

  it("global-error shows the digest and a retry button without the error message", () => {
    const reset = vi.fn();
    // global-error는 자체 <html><body>를 렌더한다 — 테스트에서는 내용만 확인한다.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<GlobalError error={serverError()} reset={reset} />);
    expect(container.textContent).toContain("2338101645");
    expect(container.textContent).not.toContain("owner@potata.example");
    screen.getByRole("button", { name: /다시 시도/ }).click();
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
