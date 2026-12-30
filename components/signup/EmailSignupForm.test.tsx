import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider, useLanguage } from "@/components/providers/LanguageProvider";
import { EmailSignupForm } from "./EmailSignupForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
function SwitchLanguage() {
  const { setLocale } = useLanguage();
  return <button onClick={() => setLocale("en")}>English</button>;
}
describe("EmailSignupForm language", () => {
  it("비밀번호 입력 전에 두 언어로 규칙을 이름표 밖에 표시한다", () => {
    render(<LanguageProvider initialLocale="ko"><EmailSignupForm onClose={vi.fn()} /><SwitchLanguage /></LanguageProvider>);
    expect(screen.getByLabelText("비밀번호")).toBeTruthy();
    expect(screen.getByText(/8자 이상.*72바이트 이하.*공백만/).closest("label")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(screen.getByText(/at least 8 characters.*at most 72 bytes.*Spaces alone are not allowed/).closest("label")).toBeNull();
  });

  it("keeps inputs and localizes a password mismatch when language changes", () => {
    // Given
    render(<LanguageProvider initialLocale="ko"><EmailSignupForm onClose={vi.fn()} /><SwitchLanguage /></LanguageProvider>);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "user@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "different123" } });
    fireEvent.click(screen.getByRole("button", { name: "다음 — 이메일 인증" }));
    expect(screen.getByRole("alert").textContent).toBe("비밀번호가 일치하지 않습니다.");
    // When
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    // Then
    expect(screen.getByRole("alert").textContent).toBe("Passwords do not match.");
    expect(screen.getByLabelText("Email").getAttribute("value")).toBe("user@example.com");
    expect(screen.getByLabelText("Password").getAttribute("value")).toBe("password123");
    expect(screen.getByLabelText("Confirm password").getAttribute("value")).toBe("different123");
  });
  it.each([["a".repeat(7), "비밀번호는 8자 이상이어야 합니다."], ["가".repeat(25), "비밀번호가 너무 깁니다. 더 짧게 입력해주세요."]])("explains why %j is not accepted without sending it", (password, message) => {
    const send = vi.spyOn(globalThis, "fetch");
    render(<LanguageProvider initialLocale="ko"><EmailSignupForm onClose={vi.fn()} /></LanguageProvider>);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "user@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: password } });
    fireEvent.click(screen.getByRole("button", { name: "다음 — 이메일 인증" }));
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(send).not.toHaveBeenCalled();
    send.mockRestore();
  });
});
