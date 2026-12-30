import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MyPage from "@/app/mypage/page";
import ProfileOnboardingPage from "@/app/onboarding/profile/page";
import { ProfileOnboardingForm } from "./ProfileOnboardingForm";

const { replace, refresh } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
const sessionUpdate = vi.hoisted(() => vi.fn());
const user = { name: "New member" };
const router = { replace, refresh };
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: "ko" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ update: sessionUpdate, data: { user }, status: "authenticated" }) }));

const profile = { success: true, data: { name: "Mina", handle: null, onboardingCompletedAt: null, settings: { preferredSize: null, aiCoordinatorEnabled: true, heightCm: null, weightKg: null } } };
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("ProfileOnboardingForm", () => {
  beforeEach(() => { vi.clearAllMocks(); sessionUpdate.mockReset(); user.name = "New member"; });
  afterEach(() => { vi.useRealTimers(); });

  async function submitProfile(success = true) {
    const saveResult = vi.fn(async () => ({ success }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 200, ok: true, json: async () => profile })
      .mockResolvedValueOnce({ ok: success, json: saveResult });
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<ProfileOnboardingForm returnTo="/mypage" />);
    fireEvent.change(await screen.findByLabelText("표시 이름"), { target: { value: "하늘" } });
    fireEvent.change(screen.getByLabelText("핸들"), { target: { value: "mina_2026" } });
    fireEvent.click(screen.getByLabelText("이용약관 동의 (필수)"));
    fireEvent.click(screen.getByLabelText("개인정보 처리방침 동의 (필수)"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "프로필 완성하기" })); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    const savedName = JSON.parse(fetchMock.mock.calls[1][1].body).name;
    expect(savedName).toBe("하늘");
    return { ...view, fetchMock, saveResult, savedName };
  }

  it("저장한 이름을 로그인 정보에 반영한 뒤 마이페이지에 표시한다", async () => {
    const pending = Promise.withResolvers<void>();
    sessionUpdate.mockImplementationOnce(async () => { await pending.promise; user.name = savedName; });
    const { saveResult, savedName, rerender } = await submitProfile();
    expect(sessionUpdate).toHaveBeenCalledExactlyOnceWith({ refreshProfile: true });
    expect(saveResult).toHaveBeenCalledBefore(sessionUpdate);
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(); });
    expect(replace).toHaveBeenCalledExactlyOnceWith("/mypage");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    rerender(<MyPage />);
    expect(screen.getByRole("heading", { name: /하늘/ })).toBeTruthy();
  });

  it("화면이 바뀌기 전에 연달아 눌러도 한 번만 저장한다", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 200, ok: true, json: async () => ({ ...profile, data: { ...profile.data, handle: "mina_2026" } }) })
      .mockResolvedValue({ ok: false, json: async () => ({ success: false }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<ProfileOnboardingForm returnTo="/mypage" />);
    await screen.findByLabelText("표시 이름");
    fireEvent.click(screen.getByLabelText("이용약관 동의 (필수)"));
    fireEvent.click(screen.getByLabelText("개인정보 처리방침 동의 (필수)"));
    const save = screen.getByRole("button", { name: "프로필 완성하기" });
    await act(async () => { save.click(); save.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => { save.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("저장이 거절되면 로그인 정보를 갱신하거나 이동하지 않는다", async () => {
    await submitProfile(false);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(sessionUpdate).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("로그인 정보 갱신이 실패해도 저장 오류 없이 즉시 이동한다", async () => {
    sessionUpdate.mockRejectedValueOnce(new TypeError("offline"));
    await submitProfile();
    expect(sessionUpdate).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledExactlyOnceWith("/mypage");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("갱신을 5초만 기다리고 늦은 응답이 와도 한 번만 이동한다", async () => {
    const pending = Promise.withResolvers<void>();
    sessionUpdate.mockReturnValueOnce(pending.promise);
    const { fetchMock } = await submitProfile();
    await act(() => vi.advanceTimersByTimeAsync(4999));
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(replace).toHaveBeenCalledExactlyOnceWith("/mypage");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { pending.resolve(); });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(sessionUpdate).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("갱신 도중 화면을 닫으면 타이머를 해제하고 응답이 와도 이동하지 않는다", async () => {
    const pending = Promise.withResolvers<void>();
    sessionUpdate.mockReturnValueOnce(pending.promise);
    const { unmount } = await submitProfile();
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { pending.resolve(); });
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders a fixed @ adornment outside the stored handle input", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, ok: true, json: async () => profile }));
    render(<ProfileOnboardingForm returnTo="/" />);
    const input = await screen.findByLabelText("핸들");
    expect(input.getAttribute("value")).toBe("");
    expect(screen.getByText("@").getAttribute("aria-hidden")).toBe("true");
  });

  it("rejects uppercase feedback without silently converting it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, ok: true, json: async () => profile }));
    render(<ProfileOnboardingForm returnTo="/" />);
    const input = await screen.findByLabelText("핸들");
    fireEvent.change(input, { target: { value: "Mina_1" } });
    fireEvent.blur(input);
    expect((await screen.findByRole("status")).textContent).toContain("대문자와 공백은 사용할 수 없습니다");
    expect((input as HTMLInputElement).value).toBe("Mina_1");
  });

  it("checks a valid handle and reports a duplicate", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => url.startsWith("/api/auth/handle/check")
      ? { status: 200, ok: true, json: async () => ({ available: false }) }
      : { status: 200, ok: true, json: async () => profile });
    vi.stubGlobal("fetch", fetchMock);
    render(<ProfileOnboardingForm returnTo="/" />);
    const input = await screen.findByLabelText("핸들");
    fireEvent.change(input, { target: { value: "mina_2026" } });
    fireEvent.blur(input);
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/auth/handle/check?handle=mina_2026"));
    expect((await screen.findByRole("status")).textContent).toContain("이미 사용 중인 핸들");
  });

  it("shows the current avatar and uploads a selected replacement immediately", async () => {
    const withAvatar = { success: true, data: { ...profile.data, avatar: "https://google.example/mina.jpg" } };
    const fetchMock = vi.fn().mockResolvedValueOnce({ status: 200, ok: true, json: async () => withAvatar }).mockResolvedValueOnce({ status: 200, ok: true, json: async () => ({ success: true, data: { avatar: "https://storage.example/mina.png" } }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<ProfileOnboardingForm returnTo="/" />);
    expect((await screen.findByRole("img", { name: "프로필 사진 미리보기" })).getAttribute("src")).toContain("google.example");
    const input = screen.getByLabelText("프로필 사진 선택");
    fireEvent.change(input, { target: { files: [new File(["img"], "mina.png", { type: "image/png" })] } });
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/api/users/me/avatar", expect.objectContaining({ method: "POST" })));
    await waitFor(() => expect(sessionUpdate).toHaveBeenCalledWith({ refreshProfile: true }));
    expect((screen.getByRole("img", { name: "프로필 사진 미리보기" }) as HTMLImageElement).src).toContain("storage.example");
  });

  it("shows a safe upload error when avatar endpoint returns non-JSON", async () => {
    const withAvatar = { success: true, data: { ...profile.data, avatar: "https://google.example/mina.jpg" } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ status: 200, ok: true, json: async () => withAvatar }).mockResolvedValueOnce({ status: 502, ok: false, json: async () => { throw new SyntaxError("html"); } }));
    render(<ProfileOnboardingForm returnTo="/" />);
    await screen.findByRole("img", { name: "프로필 사진 미리보기" });
    fireEvent.change(screen.getByLabelText("프로필 사진 선택"), { target: { files: [new File([pngBytes], "mina.png", { type: "image/png" })] } });
    expect((await screen.findByRole("alert")).textContent).toContain("응답을 확인할 수 없습니다");
  });

  it("opens legal copy in a modal and restores focus after Escape", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, ok: true, json: async () => profile }));
    render(<ProfileOnboardingForm returnTo="/" />);
    const trigger = await screen.findByRole("button", { name: "이용약관 전문 보기" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Potata Terms of Service" })).toBeTruthy();
    expect(screen.getByText(/Pre-launch status/)).toBeTruthy();
    expect(screen.getByText(/DRAFT · NOT FOR PRODUCTION/)).toBeTruthy();
    expect(screen.getByText(/Arabic authoritative wording/)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("shows a safe error when profile loading returns non-JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 500, ok: false, json: async () => { throw new SyntaxError("html"); } }));
    render(<ProfileOnboardingForm returnTo="/" />);
    expect((await screen.findByRole("alert")).textContent).toContain("프로필을 불러오지 못했습니다");
  });

  const outside = "/\t/other.example";
  it.each([["앱 밖 주소", outside, "/"], ["앱 안 주소", "/shop?tag=summer", "/shop?tag=summer"]])("이미 마친 회원은 %s 대신 앱 안의 화면으로 이동한다", async (_name, returnTo, expected) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, ok: true, json: async () => ({ success: true, data: { ...profile.data, handle: "mina", onboardingCompletedAt: "2026-01-01T00:00:00.000Z" } }) }));
    render(<ProfileOnboardingForm returnTo={returnTo} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(expected));
  });

  it.each([["앱 밖 주소", outside, "/"], ["앱 안 주소", "/shop?tag=summer", "/shop?tag=summer"]])("프로필을 저장하면 %s 대신 앱 안의 화면으로 이동한다", async (_name, returnTo, expected) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, ok: true, json: async () => ({ ...profile, data: { ...profile.data, handle: "mina_2026" } }) }));
    const { container } = render(<ProfileOnboardingForm returnTo={returnTo} />);
    await screen.findByLabelText("핸들");
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(expected));
  });

  it("프로필 페이지는 앱 안의 주소만 양식에 넘긴다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 401, ok: false, json: async () => ({}) }));
    render(await ProfileOnboardingPage({ searchParams: Promise.resolve({ returnTo: outside }) }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?callbackUrl=" + encodeURIComponent("/onboarding/profile?returnTo=/")));
  });
});
