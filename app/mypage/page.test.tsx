import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MyPage from "./page";

const { replaceMock, pushMock, session } = vi.hoisted(() => ({ replaceMock: vi.fn(), pushMock: vi.fn(), session: { status: "authenticated", get image(): string | null { return "https://storage.example/mira.png"; } } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: replaceMock, push: pushMock, refresh: vi.fn() }) }));
vi.mock("@/lib/reload-page", () => ({ reloadPage: vi.fn() }));
const { calls, signOutMock } = vi.hoisted(() => { const calls: string[] = []; return { calls, signOutMock: vi.fn(async () => { calls.push("signOut"); }) }; });
vi.mock("next-auth/react", () => ({ useSession: () => session.status === "authenticated" ? { status: "authenticated", data: { user: { id: "u1", name: "Mira", email: "mira@example.com", image: session.image } } } : { status: session.status, data: null }, signOut: signOutMock }));
vi.mock("@/store/cart-store", () => ({ clearCartForSignOut: () => { calls.push("clearCart"); } }));
vi.mock("next/image", async (importOriginal) => {
  const { default: Image } = await importOriginal<typeof import("next/image")>();
  return { default: (props: import("next/image").ImageProps) => <Image {...props} alt={props.alt} data-src={props.src} /> };
});
vi.mock("next/link", () => ({ default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => <a href={href}>{children}</a> }));
vi.mock("framer-motion", () => ({ motion: { div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div>, button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button> } }));

describe("MyPage navigation", () => {
  afterEach(() => vi.restoreAllMocks());

  it("저장된 프로필 사진을 원래 주소로 표시한다", () => {
    render(<MyPage />);
    expect(screen.getByRole("img", { name: "Mira" }).getAttribute("data-src")).toBe("https://storage.example/mira.png");
    expect(screen.getByRole("img", { name: "Mira" }).getAttribute("src")).toBe("https://storage.example/mira.png");
  });

  it("사진이 없으면 회원 이름이 붙은 기본 그림을 표시한다", () => {
    vi.spyOn(session, "image", "get").mockReturnValue(null);
    const { container } = render(<MyPage />);
    expect(screen.getByRole("img", { name: "Mira" }).localName).toBe("svg");
    expect(container.querySelector("img")).toBeNull();
  });

  it("설명형 My Posts 링크를 정확히 한 번 표시한다", () => {
    render(<MyPage />);
    const link = screen.getByRole("link", { name: /My Posts/ });
    expect(link.getAttribute("href")).toBe("/mypage/posts");
    expect(screen.getAllByText("My Posts")).toHaveLength(1);
    expect(screen.getByText("Manage OOTD · reviews · Q&A")).toBeTruthy();
  });

  it("지원되는 메뉴를 실제 경로로 연결한다", () => {
    render(<MyPage />);
    expect(screen.getByRole("link", { name: /Wishlist/ }).getAttribute("href")).toBe("/liked");
    expect(screen.getByRole("link", { name: /Settings/ }).getAttribute("href")).toBe("/mypage/settings");
    expect(screen.getByRole("link", { name: /Benefits/ }).getAttribute("href")).toBe("/mypage/benefits");
  });

  it("로그아웃을 누르면 장바구니를 먼저 비운 뒤 로그아웃한다", async () => {
    render(<MyPage />);
    fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
    await waitFor(() => expect(calls).toEqual(["clearCart", "signOut"]));
  });
});

describe("MyPage — 로그인 화면으로 보내기 전 확인", () => {
  const fetchMock = vi.fn();
  const reply = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "application/json" } });
  const NOTICE = "We couldn't check your sign-in for a moment";
  beforeEach(() => { session.status = "unauthenticated"; replaceMock.mockClear(); pushMock.mockClear(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { session.status = "authenticated"; vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

  it("서버가 200과 null을 주면 로그인 화면으로 보낸다", async () => {
    window.history.replaceState(null, "", "/mypage?from=shop");
    fetchMock.mockResolvedValue(reply(200, "null"));
    render(<MyPage />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login?callbackUrl=%2Fmypage%3Ffrom%3Dshop"));
    expect(fetchMock.mock.calls).toEqual([["/api/auth/session", { cache: "no-store" }]]);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it.each([
    ["확인하지 못한 응답(503)", async () => reply(503, "null")],
    ["로그인이 유지된 응답", async () => reply(200, JSON.stringify({ user: { id: "u1" } }))],
    ["연결 실패", async () => { throw new TypeError("Failed to fetch"); }],
  ])("%s이면 보내지 않고 안내를 보인다", async (_label, answer) => {
    fetchMock.mockImplementation(answer);
    render(<MyPage />);
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("직접 로그아웃하면 확인하지 않고 홈으로 간다", async () => {
    session.status = "authenticated";
    fetchMock.mockImplementation(async () => reply(200, "null"));
    const { rerender } = render(<MyPage />);
    // 실제 signOut은 끝나기 전에 화면의 session을 먼저 비운다.
    signOutMock.mockImplementationOnce(async () => { session.status = "unauthenticated"; rerender(<MyPage />); });
    fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("답을 기다리는 사이 화면을 떠났으면 보내지 않는다", async () => {
    let answer: (response: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
    const { unmount } = render(<MyPage />);
    unmount();
    answer(reply(200, "null"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("확인이 끝나기 전에는 보내지 않고, 한 화면에서 한 번만 묻는다", async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
    const view = render(<MyPage />);
    view.rerender(<MyPage />);
    expect(replaceMock).not.toHaveBeenCalled();
    answer(reply(503, "null"));
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    view.rerender(<MyPage />);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("확인 중(loading)에는 서버에 묻지 않는다", () => {
    session.status = "loading";
    render(<MyPage />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });
});
