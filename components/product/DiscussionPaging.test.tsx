import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import type { Locale } from "@/lib/i18n/locale";
import { QASection } from "./QASection";
import { ReviewSection } from "./ReviewSection";

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "me" } }, status: "authenticated" }) }));
vi.mock("next/image", () => ({ default: () => <span role="img" /> }));

const DATE = "2026-01-01T00:00:00.000Z";
const question = (id: string, userId = "other") => ({ id, userId, userName: "Kim", productId: "p1", content: `문의 ${id}`, answers: [], createdAt: DATE, updatedAt: DATE });
const review = (id: string, userId = "other") => ({ id, userId, userName: "Kim", productId: "p1", rating: 5, comment: `리뷰 ${id}`, imageUrls: [], createdAt: DATE, updatedAt: DATE });
const questions = (ids: string[], nextCursor?: string | null) => ({ success: true, data: { questions: ids.map((id) => question(id)), questionCount: 45, viewerIsAdmin: false, nextCursor } });
const reviews = (items: ReturnType<typeof review>[], nextCursor?: string | null, extra = {}) => ({ success: true, data: { reviews: items, averageRating: 4.2, reviewCount: 45, nextCursor, ...extra } });

const send = vi.fn();
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const show = (node: React.ReactNode, locale: Locale = "ko") => render(<LanguageProvider initialLocale={locale}>{node}</LanguageProvider>);
const more = () => screen.findByRole("button", { name: "더 보기" });

beforeEach(() => {
  send.mockReset();
  vi.stubGlobal("fetch", send);
});

describe("상품 문의·리뷰 더 보기", () => {
  it.each([
    ["문의", QASection, questions(["1", "2"], "2"), questions(["2", "3"], null), "questions"],
    ["리뷰", ReviewSection, reviews([review("1"), review("2")], "2"), reviews([review("2"), review("3")], null), "reviews"],
  ] as const)("%s를 이어 받아 중복 없이 붙이고 끝나면 버튼을 없앤다", async (label, Section, first, second, path) => {
    send.mockResolvedValueOnce(reply(first)).mockResolvedValueOnce(reply(second));
    show(<Section productId="p1" />);
    fireEvent.click(await more());
    expect(await screen.findByText(`${label} 3`)).toBeTruthy();
    expect(screen.getAllByText(new RegExp(`^${label} \\d$`)).map((node) => node.textContent)).toEqual([`${label} 1`, `${label} 2`, `${label} 3`]);
    expect(send).toHaveBeenLastCalledWith(`/api/products/p1/${path}?cursor=2`);
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
    expect(screen.getByText(/45/)).toBeTruthy();
  });

  it.each([
    ["오류 응답", () => Promise.resolve(reply({ success: false }, 500))],
    ["연결 실패", () => Promise.reject(new Error("offline"))],
  ])("%s이면 받은 목록을 두고 다시 누를 수 있다", async (_name, fail) => {
    send.mockResolvedValueOnce(reply(questions(["1"], "1"))).mockImplementationOnce(fail).mockResolvedValueOnce(reply(questions(["2"], null)));
    show(<QASection productId="p1" />);
    fireEvent.click(await more());
    expect((await screen.findByRole("alert")).textContent).toBe("더 불러오지 못했습니다. 다시 시도해 주세요.");
    expect(screen.getByText("문의 1")).toBeTruthy();
    fireEvent.click(await more());
    expect(await screen.findByText("문의 2")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["문의", QASection, questions(["1"], "1"), questions(["9"], "9"), questions(["2"], null)],
    ["리뷰", ReviewSection, reviews([review("1")], "1"), reviews([review("9")], "9"), reviews([review("2")], null)],
  ] as const)("상품이 바뀐 뒤 늦게 온 %s 목록은 버린다", async (label, Section, first, other, late) => {
    let finish: ((value: unknown) => void) | undefined;
    send.mockResolvedValueOnce(reply(first)).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(reply(other));
    const view = show(<Section productId="p1" />);
    fireEvent.click(await more());
    expect(screen.getByRole("button", { name: "불러오는 중..." })).toHaveProperty("disabled", true);
    view.rerender(<LanguageProvider initialLocale="ko"><Section productId="p2" /></LanguageProvider>);
    expect(await screen.findByText(`${label} 9`)).toBeTruthy();
    await act(async () => finish?.(reply(late)));
    expect(screen.queryByText(`${label} 2`)).toBeNull();
    expect(await more()).toHaveProperty("disabled", false);
  });

  it.each([
    ["문의", QASection, questions(["1"]), questions(["9"])],
    ["리뷰", ReviewSection, reviews([review("1")]), reviews([review("9")])],
  ] as const)("앞 상품의 %s 첫 목록이 늦게 와도 지금 상품의 목록을 덮지 않는다", async (label, Section, late, current) => {
    let finish: ((value: unknown) => void) | undefined;
    send.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(reply(current));
    const view = show(<Section productId="p1" />);
    view.rerender(<LanguageProvider initialLocale="ko"><Section productId="p2" /></LanguageProvider>);
    expect(await screen.findByText(`${label} 9`)).toBeTruthy();
    await act(async () => finish?.(reply(late)));
    expect(screen.getByText(`${label} 9`)).toBeTruthy();
    expect(screen.queryByText(`${label} 1`)).toBeNull();
    // nextCursor가 없는 응답은 끝으로 본다.
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("뒤 페이지에 있는 본인 리뷰를 맨 위에서 고칠 수 있고 이어 받아도 한 번만 보인다", async () => {
    const mine = review("mine", "me");
    send.mockResolvedValueOnce(reply(reviews([review("1")], "1", { myReview: mine }))).mockResolvedValueOnce(reply(reviews([mine, review("2")], null)));
    show(<ReviewSection productId="p1" />);
    const first = (await screen.findAllByRole("listitem"))[0]!;
    expect(within(first).getByText("리뷰 mine")).toBeTruthy();
    expect(within(first).getByRole("button", { name: "리뷰 삭제" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "리뷰 작성하기" })).toBeNull();
    fireEvent.click(await more());
    expect(await screen.findByText("리뷰 2")).toBeTruthy();
    expect(screen.getAllByText("리뷰 mine")).toHaveLength(1);
    fireEvent.click(within(first).getByRole("button", { name: "리뷰 수정" }));
    expect(screen.getByDisplayValue("리뷰 mine")).toBeTruthy();
  });

  it("첫 페이지에 이미 있는 본인 리뷰는 자리를 바꾸지 않는다", async () => {
    const mine = review("mine", "me");
    send.mockResolvedValueOnce(reply(reviews([review("1"), mine], null, { myReview: mine })));
    show(<ReviewSection productId="p1" />);
    await screen.findByText("리뷰 mine");
    expect(screen.getAllByText(/^리뷰 (1|mine)$/).map((node) => node.textContent)).toEqual(["리뷰 1", "리뷰 mine"]);
  });
});

describe("문의 한도 안내", () => {
  it.each([
    ["ko", "QUESTION_TOO_FREQUENT", /문의 요청이 너무 잦습니다/],
    ["ko", "QUESTION_DAILY_LIMIT", /오늘 쓸 수 있는 문의를 모두/],
    ["en", "QUESTION_TOO_FREQUENT", /Too many question requests/],
    ["en", "QUESTION_DAILY_LIMIT", /today's question limit/],
  ] as const)("%s %s 안내를 보여 주고 쓰던 내용을 유지한다", async (locale, code, message) => {
    send.mockResolvedValueOnce(reply(questions([]))).mockResolvedValueOnce(reply({ success: false, code }, 429));
    const { container } = show(<QASection productId="p1" />, locale);
    fireEvent.click(await screen.findByRole("button", { name: locale === "ko" ? "문의하기" : /ask/i }));
    fireEvent.change(container.querySelector("textarea")!, { target: { value: "재입고되나요?" } });
    fireEvent.submit(container.querySelector("form")!);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByDisplayValue("재입고되나요?")).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("문의 수정이 너무 잦으면 안내하고 고치던 내용을 유지한다", async () => {
    send
      .mockResolvedValueOnce(reply({ success: true, data: { questions: [question("1", "me")], questionCount: 1, viewerIsAdmin: false } }))
      .mockResolvedValueOnce(reply({ success: false, code: "EDIT_TOO_FREQUENT" }, 429));
    const { container } = show(<QASection productId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: /수정/ }));
    fireEvent.change(container.querySelector("textarea")!, { target: { value: "고친 문의" } });
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(screen.getByText(/수정 요청이 너무 잦습니다/)).toBeTruthy());
    expect(screen.getByDisplayValue("고친 문의")).toBeTruthy();
  });
});
