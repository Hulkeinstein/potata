import { webcrypto } from "node:crypto";
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CheckoutClient from "@/app/checkout/CheckoutClient";
import { TryOnContent } from "@/app/try-on/TryOnContent";
import { ProductPostCard } from "@/components/mypage/ProductPostCard";
import { OOTDComments } from "@/components/ootd/OOTDComments";
import { OOTDPostForm } from "@/components/ootd/OOTDPostForm";
import { WhatToWearClient } from "@/components/ootd/WhatToWearClient";
import { QASection } from "@/components/product/QASection";
import { ReviewSection } from "@/components/product/ReviewSection";
import FollowButton from "@/components/profile/FollowButton";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { UserSettingsForm } from "@/components/settings/UserSettingsForm";
import { sharedMessages } from "@/lib/i18n/shared-messages";
import type { CartItem, Product } from "@/types";

const product = { id: "p1", name: "Jacket", brand: "Potata", price: 100, imageUrl: "/jacket.png", category: "Outer", description: "" } as unknown as Product;
const cart = vi.hoisted(() => ({ items: [] as unknown[], clearCart: vi.fn() }));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "me", name: "Me", email: "me@example.com" } }, status: "authenticated", update: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams("product=p1"),
}));
vi.mock("next/image", () => ({ default: ({ alt }: { readonly alt: string }) => <span role="img" aria-label={alt} /> }));
vi.mock("@/store/cart-store", () => {
  const store = { get items() { return cart.items; }, clearCart: cart.clearCart, hasHydrated: true };
  return { useCartStore: Object.assign((selector?: (value: typeof store) => unknown) => (selector ? selector(store) : store), { persist: { rehydrate: vi.fn() } }) };
});

const notice = sharedMessages.ko.profilePreparing;
const alertMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const required = () => json({ success: false, code: "ONBOARDING_REQUIRED", canComplete: false, error: "x" }, 403);

/** 쓰기 요청 하나만 완료 확인에 막히고, 화면을 그리는 조회는 정상 응답한다. */
function stubFetch(blocked: { url: string; method: string }, reads: Record<string, unknown> = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === blocked.url && (init?.method ?? "GET") === blocked.method) return required();
    return json(reads[url] ?? { success: true, data: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.filter(([input, init]) => String(input) === blocked.url && (init?.method ?? "GET") === blocked.method).length;
}
const show = (node: ReactNode) => render(<LanguageProvider initialLocale="ko">{node}</LanguageProvider>);
async function expectNotice(sent: () => number) {
  await waitFor(() => expect(alertMock).toHaveBeenCalledTimes(1));
  expect(alertMock).toHaveBeenCalledWith(notice);
  expect(sent()).toBe(1);
}

beforeEach(() => {
  alertMock.mockReset();
  cart.items = [];
  cart.clearCart.mockClear();
  sessionStorage.clear();
  vi.stubGlobal("alert", alertMock);
  vi.stubGlobal("confirm", vi.fn(() => false));
  vi.stubGlobal("crypto", webcrypto);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("프로필 설정이 필요하다는 응답을 받은 화면", () => {
  it("주문: 안내하고 장바구니와 버튼을 그대로 둔다", async () => {
    cart.items = [{ product, quantity: 1 } as CartItem];
    const sent = stubFetch({ url: "/api/orders", method: "POST" });
    show(<CheckoutClient ordersOpen={true} />);
    fireEvent.change(screen.getByRole("textbox", { name: "수령인" }), { target: { value: "Test Buyer" } });
    fireEvent.change(screen.getByRole("textbox", { name: "전화번호" }), { target: { value: "+971501234567" } });
    fireEvent.change(screen.getByRole("textbox", { name: "건물·도로·지역" }), { target: { value: "Test Building 12" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Dubai" } });
    fireEvent.click(screen.getByRole("button", { name: "주문하기" }));
    await expectNotice(sent);
    expect(cart.clearCart).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "주문하기" })).toHaveProperty("disabled", false));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AI 피팅: 안내하고 오류 문구를 띄우지 않는다", async () => {
    // jsdom은 이미지를 읽거나 그리지 않으므로 사진 축소 단계만 대신한다
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement) {
      queueMicrotask(() => this.onload?.(new Event("load")));
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");
    const sent = stubFetch({ url: "/api/try-on", method: "POST" });
    const view = show(<TryOnContent products={[product]} />);
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(["image"], "me.jpg", { type: "image/jpeg" })] } });
    const button = screen.getByRole("button", { name: "가상 착장 생성" });
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
    fireEvent.click(button);
    await expectNotice(sent);
    await waitFor(() => expect(screen.getByRole("button", { name: "가상 착장 생성" })).toHaveProperty("disabled", false));
    expect(screen.queryByText("가상 착장을 생성하지 못했습니다. 다시 시도해주세요.")).toBeNull();
  });

  it("게시물: 안내하고 고른 사진과 글을 그대로 둔다", async () => {
    const onPosted = vi.fn();
    const sent = stubFetch({ url: "/api/ootd", method: "POST" });
    show(<OOTDPostForm products={[]} onClose={vi.fn()} onPosted={onPosted} />);
    fireEvent.change(screen.getByLabelText("사진 (최대 5장)"), { target: { files: [new File(["image"], "look.jpg", { type: "image/jpeg" })] } });
    fireEvent.change(screen.getByLabelText("이 착장을 설명해보세요..."), { target: { value: "내 글" } });
    fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
    await expectNotice(sent);
    expect(onPosted).not.toHaveBeenCalled();
    expect(screen.queryByText("게시에 실패했어요.")).toBeNull();
    expect(screen.getByLabelText("이 착장을 설명해보세요...")).toHaveProperty("value", "내 글");
  });

  it("댓글: 안내하고 쓴 내용을 그대로 둔다", async () => {
    const onCountChange = vi.fn();
    const sent = stubFetch({ url: "/api/ootd/o1/comments", method: "POST" }, { "/api/ootd/o1/comments": { success: true, data: { items: [], nextCursor: null } } });
    show(<OOTDComments postId="o1" initialCount={0} currentUserId="me" authStatus="authenticated" onCountChange={onCountChange} onRequireLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "댓글 펼치기 (0)" }));
    await screen.findByText("첫 댓글을 남겨보세요.");
    fireEvent.change(screen.getByLabelText("댓글 내용"), { target: { value: "새 댓글" } });
    fireEvent.click(screen.getByRole("button", { name: "댓글 작성" }));
    await expectNotice(sent);
    expect(onCountChange).not.toHaveBeenCalled();
    expect(screen.queryByText("댓글을 등록하지 못했어요.")).toBeNull();
    expect(screen.getByLabelText("댓글 내용")).toHaveProperty("value", "새 댓글");
  });

  it("상품 문의: 안내하고 실패 문구를 띄우지 않는다", async () => {
    const sent = stubFetch(
      { url: "/api/products/p1/questions", method: "POST" },
      { "/api/products/p1/questions": { success: true, data: { questions: [], questionCount: 0, viewerIsAdmin: false } } },
    );
    show(<QASection productId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: "문의하기" }));
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "재입고되나요?" } });
    fireEvent.submit(box.closest("form")!);
    await expectNotice(sent);
    expect(screen.queryByText("질문 제출에 실패했습니다.")).toBeNull();
    expect(box).toHaveProperty("value", "재입고되나요?");
  });

  it("상품 리뷰: 구매 안내가 아니라 프로필 안내를 띄운다", async () => {
    const sent = stubFetch(
      { url: "/api/products/p1/reviews", method: "POST" },
      { "/api/products/p1/reviews": { success: true, data: { reviews: [], averageRating: 0, reviewCount: 0 } } },
    );
    show(<ReviewSection productId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: /리뷰 작성하기/ }));
    const box = screen.getByRole("textbox");
    fireEvent.click(screen.getByRole("button", { name: /4/ }));
    fireEvent.submit(box.closest("form")!);
    await expectNotice(sent);
    expect(screen.queryByText("해당 상품을 구매한 사용자만 리뷰를 작성할 수 있습니다.")).toBeNull();
  });

  it("내 리뷰 수정: 안내하고 수정 상태를 유지한다", async () => {
    const onChange = vi.fn();
    const sent = stubFetch({ url: "/api/products/p1/reviews", method: "POST" });
    show(<ProductPostCard item={{ type: "review", id: "r1", productId: "p1", productName: "재킷", productImageUrl: null, rating: 4, comment: "좋아요", imageUrls: [], createdAt: "2026-08-22T00:00:00Z", updatedAt: "2026-08-22T00:00:00Z" }} onChange={onChange} onDelete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await expectNotice(sent);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("리뷰 내용")).toBeTruthy();
  });

  it("설정: 안내하고 '저장 중' 표시를 지운다", async () => {
    const sent = stubFetch({ url: "/api/users/me/settings", method: "PATCH" }, {
      "/api/users/me/settings": { success: true, data: { preferredSize: "M", aiCoordinatorEnabled: true, heightCm: 170, weightKg: 60 } },
      "/api/users/me/onboarding": { success: true, data: { avatar: null } },
    });
    show(<UserSettingsForm />);
    fireEvent.click(await screen.findByRole("button", { name: "설정 저장" }));
    await expectNotice(sent);
    const button = await screen.findByRole("button", { name: "설정 저장" });
    expect(button).toHaveProperty("disabled", false);
    expect(screen.queryByText("저장 중입니다.")).toBeNull();
    expect(screen.queryByText("설정을 저장하지 못했습니다.")).toBeNull();
  });

  it("좋아요: 표시를 되돌린 뒤 안내한다", async () => {
    const item = { id: "o1", imageUrls: ["/look.jpg"], caption: null, createdAt: "2026-08-22T00:00:00Z", author: { id: "other", name: "Mina", handle: "mina", avatar: null }, products: [], likeCount: 3, commentCount: 0, isLiked: false };
    const sent = stubFetch({ url: "/api/ootd/o1/like", method: "POST" }, { "/api/ootd?tab=all": { success: true, data: { items: [item], nextCursor: null } } });
    show(<WhatToWearClient products={[]} />);
    const button = await screen.findByRole("button", { name: "좋아요" });
    let shownAtNotice = "";
    alertMock.mockImplementation(() => { shownAtNotice = `${button.getAttribute("aria-label")} ${button.textContent}`; });
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toBe("좋아요 취소");
    await expectNotice(sent);
    expect(shownAtNotice).toMatch(/^좋아요 .*3/);
    expect(shownAtNotice).not.toContain("취소");
  });

  it("팔로우: 표시를 되돌린 뒤 안내한다", async () => {
    const sent = stubFetch({ url: "/api/users/other/follow", method: "POST" });
    const view = show(<FollowButton targetUserId="other" initialFollowing={false} initialCount={7} />);
    let shownAtNotice = "";
    alertMock.mockImplementation(() => { shownAtNotice = view.container.textContent ?? ""; });
    fireEvent.click(screen.getByRole("button", { name: "팔로우" }));
    expect(view.container.textContent).toContain("8");
    await expectNotice(sent);
    expect(shownAtNotice).toContain("7");
    expect(shownAtNotice).not.toContain("팔로잉");
    await waitFor(() => expect(screen.getByRole("button", { name: "팔로우" })).toHaveProperty("disabled", false));
    expect(view.container.textContent).toContain("7");
  });
});
