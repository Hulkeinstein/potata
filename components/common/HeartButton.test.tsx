import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCartForSignOut, useCartStore } from "@/store/cart-store";
import { StoreSync } from "@/components/providers/StoreSync";
import { useWishlistStore } from "@/store/wishlist-store";
import { HeartButton } from "./HeartButton";

const push = vi.fn();
let userId: string | undefined;
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/shop" }));
vi.mock("next-auth/react", () => ({
  useSession: () => userId
    ? { status: "authenticated", data: { user: { id: userId } } }
    : { status: "unauthenticated", data: null },
}));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: "ko" }) }));

const storage = localStorage;
const reads: PromiseWithResolvers<Response>[] = [];
const requests: PromiseWithResolvers<Response>[] = [];
const post = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => {
  const request = Promise.withResolvers<Response>();
  requests.push(request);
  return request.promise;
});

async function list(index: number, productIds: string[]) {
  await act(async () => {
    reads[index].resolve(Response.json({ success: true, data: { productIds } }));
  });
}

async function respond(index: number, liked: boolean, status = 200) {
  await act(async () => {
    requests[index].resolve(Response.json({ success: status === 200, data: { liked } }, { status }));
  });
}

beforeEach(() => {
  userId = "a";
  reads.length = 0;
  requests.length = 0;
  vi.clearAllMocks();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url !== "/api/wishlist") return Promise.resolve(Response.json({ success: true, data: { items: [], productIds: [] } }));
    if (init.method === "POST") return post(url, init);
    const read = Promise.withResolvers<Response>();
    reads.push(read);
    return read.promise;
  });
  useCartStore.setState({ ownerId: "a", items: [], hasHydrated: true, transfer: "none" });
  useWishlistStore.getState().clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("상품별 찜 저장", () => {
  it.each([5, 6])("같은 상품의 두 버튼을 번갈아 %i번 눌러도 한 번에 하나만 보낸다", async count => {
    render(<><HeartButton productId="p" /><HeartButton productId="p" /></>);
    const buttons = screen.getAllByRole("button");
    for (let i = 0; i < count; i++) {
      fireEvent.click(buttons[i % 2]);
      expect(screen.getAllByRole("button", { name: i % 2 ? "좋아요" : "좋아요 취소" })).toHaveLength(2);
      expect(post).toHaveBeenCalledTimes(1);
    }
    await respond(0, true);
    expect(post).toHaveBeenCalledTimes(count === 6 ? 2 : 1);
    if (count === 6) await respond(1, false);
    expect(screen.getAllByRole("button", { name: count === 6 ? "좋아요" : "좋아요 취소" })).toHaveLength(2);
    expect(post).toHaveBeenCalledTimes(count === 6 ? 2 : 1);
  });

  it("서버가 이미 마지막 상태라면 다시 보내지 않는다", async () => {
    render(<HeartButton productId="p" />);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    await respond(0, false);
    expect(post).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
  });

  it("후속 요청 중의 클릭도 모으고 실패하면 직전에 확인한 상태로 돌아간다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<HeartButton productId="p" />);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    await respond(0, true);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(post).toHaveBeenCalledTimes(2);
    await respond(1, false, 409);
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
    expect(post).toHaveBeenCalledTimes(2);
    fireEvent.click(button);
    await respond(2, false);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
  });

  it("다른 상품은 즉시 보내고 화면을 떠나도 보낸 요청을 취소하지 않는다", async () => {
    const view = render(<><HeartButton productId="p" /><HeartButton productId="q" /></>);
    for (const button of screen.getAllByRole("button")) fireEvent.click(button);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenNthCalledWith(2, "/api/wishlist", expect.objectContaining({ body: '{"productId":"q"}' }));
    view.unmount();
    await respond(1, true);
    await respond(0, false);
    expect(useWishlistStore.getState().items).toEqual(["q"]);
  });

  it("회원이 바뀌면 이전 회원의 응답과 대기 중 클릭을 무시한다", async () => {
    const view = render(<><StoreSync /><HeartButton productId="p" /></>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    userId = "b";
    view.rerender(<><StoreSync /><HeartButton productId="p" /></>);
    fireEvent.click(button);
    expect(post).toHaveBeenCalledTimes(2);
    await respond(0, true);
    expect(post).toHaveBeenCalledTimes(2);
    await respond(1, true);
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
  });

  it("하트가 없는 화면에서 회원이 바뀌어도 이전 회원의 후속 요청을 보내지 않는다", async () => {
    const view = render(<><StoreSync /><HeartButton productId="p" /></>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    userId = "b";
    view.rerender(<StoreSync />);
    await list(1, ["q"]);
    await respond(0, true);
    expect(post).toHaveBeenCalledTimes(1);
    expect(useWishlistStore.getState().items).toEqual(["q"]);
  });

  it("첫 요청이 네트워크 오류로 실패하면 기존 찜을 복구한다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    useWishlistStore.setState({ items: ["p"] });
    render(<HeartButton productId="p" />);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
    await act(async () => requests[0].reject(new Error("offline")));
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
  });

  it("비로그인 상태에서는 확인한 경우에만 로그인 화면으로 이동한다", () => {
    userId = undefined;
    vi.stubGlobal("confirm", vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
    render(<HeartButton productId="p" />);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(push).toHaveBeenCalledExactlyOnceWith("/login");
    expect(post).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-label")).toBe("좋아요");
  });
});

describe("찜 목록 조회와 저장 순서", () => {
  it("저장보다 앞서 시작한 조회가 늦게 끝나도 저장한 상품만 보호한다", async () => {
    render(<><StoreSync /><HeartButton productId="p" /></>);
    fireEvent.click(screen.getByRole("button"));
    await respond(0, true);
    await list(0, ["q"]);
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe("좋아요 취소");
    expect([...useWishlistStore.getState().items].sort()).toEqual(["p", "q"]);
    fireEvent(window, new Event("online"));
    await list(1, []);
    expect(useWishlistStore.getState().items).toEqual([]);
  });

  it("재접속 중 조회가 끝나도 화면을 유지하고 다음 클릭으로 취소한다", async () => {
    render(<><StoreSync /><HeartButton productId="p" /></>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent(window, new Event("online"));
    await list(1, []);
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
    expect(post).toHaveBeenCalledTimes(1);
    await respond(0, true);
    expect(post).toHaveBeenCalledTimes(2);
    await respond(1, false);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
  });

  it("저장 중 새로 조회한 찜을 실패 시 복구한다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<><StoreSync /><HeartButton productId="p" /></>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    await list(0, ["p"]);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
    await respond(0, false, 409);
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("후속 저장 중 옛 조회가 도착해도 실패하면 첫 저장의 결과로 돌아간다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<><StoreSync /><HeartButton productId="p" /></>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    await respond(0, true);
    await list(0, []);
    expect(button.getAttribute("aria-label")).toBe("좋아요");
    await respond(1, false, 409);
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("장바구니 복구 전에 로그아웃해도 이전 응답과 후속 요청을 버린다", async () => {
    useCartStore.setState({ ownerId: null, hasHydrated: false });
    const hydration = Promise.withResolvers<void>();
    vi.spyOn(useCartStore.persist, "rehydrate").mockReturnValueOnce(hydration.promise);
    const view = render(<><StoreSync /><HeartButton productId="p" /><HeartButton productId="q" /></>);
    const [first, second] = screen.getAllByRole("button");
    fireEvent.click(first);
    fireEvent.click(second);
    fireEvent.click(second);
    userId = undefined;
    view.rerender(<StoreSync />);
    await act(async () => hydration.resolve());
    expect(localStorage.getItem("wishlist-storage")).toBeNull();
    await respond(0, true);
    await respond(1, true);
    expect(post).toHaveBeenCalledTimes(2);
    expect(useWishlistStore.getState().items).toEqual([]);
    expect(localStorage.getItem("wishlist-storage")).toBeNull();
  });

  it("직접 로그아웃 뒤 다른 회원으로 바로 바뀌면 새 목록이 오기 전에 찜을 비운다", async () => {
    const view = render(<><StoreSync /><HeartButton productId="p" /></>);
    await list(0, ["q"]);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(JSON.parse(localStorage.getItem("wishlist-storage")!).state).toEqual({ items: ["q", "p"] });
    fireEvent.click(button);
    clearCartForSignOut();
    userId = "b";
    view.rerender(<StoreSync />);
    expect(useWishlistStore.getState().items).toEqual([]);
    await list(1, ["r"]);
    const stored = localStorage.getItem("wishlist-storage");
    await respond(0, true);
    expect(post).toHaveBeenCalledTimes(1);
    expect(useWishlistStore.getState().items).toEqual(["r"]);
    expect(localStorage.getItem("wishlist-storage")).toBe(stored);
  });
});
