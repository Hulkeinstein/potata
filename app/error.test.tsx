import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: "ko" }) }));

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
