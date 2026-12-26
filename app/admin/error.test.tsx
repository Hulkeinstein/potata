import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const reloadPage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reload-page", () => ({ reloadPage }));
import AdminError from "./error";

describe("admin read error boundary", () => {
  it("offers retry without leaking internal error details or displaying healthy zero", () => {
    // Given: a failed read with private diagnostic text
    const reset = vi.fn();
    render(<AdminError error={new Error("private database host and password")} reset={reset} />);
    // When: the operator retries
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    // Then: the page reloads so the server is asked again, while the message stays generic
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).not.toContain("private database");
    expect(screen.queryByText("현재 확인이 필요한 운영 이슈가 없습니다.")).toBeNull();
  });

  it("shows the digest for server-log lookup without the error message", () => {
    const error = Object.assign(new Error("private database host and password"), { digest: "2338101645" });
    render(<AdminError error={error} reset={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toContain("2338101645");
    expect(screen.getByRole("alert").textContent).not.toContain("private database");
  });
});
