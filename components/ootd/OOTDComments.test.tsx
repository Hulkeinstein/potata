import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OOTDComments } from "./OOTDComments";

const page = {
  success: true,
  data: {
    items: [{ id: "c1", postId: "p1", content: "멋진 룩이에요", createdAt: "2026-08-21T00:00:00Z", author: { id: "u1", name: "Mina", handle: "mina", avatar: null }, isMine: true }],
    nextCursor: "c1",
  },
};

describe("OOTDComments", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("처음 펼칠 때만 댓글을 불러오고 다시 펼치면 캐시를 사용한다", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(page), { status: 200 }));
    render(<OOTDComments postId="p1" initialCount={1} currentUserId="u1" authStatus="authenticated" onCountChange={vi.fn()} onRequireLogin={vi.fn()} />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (1)" }));
    expect(await screen.findByText("멋진 룩이에요")).toBeTruthy();
    const author = screen.getByRole("link", { name: "Mina" });
    expect(author.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(author.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Collapse comments" }));
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (1)" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("로그아웃 상태에서 작성 시 로그인 안내를 호출한다", () => {
    const onRequireLogin = vi.fn();
    render(<OOTDComments postId="p1" initialCount={0} authStatus="unauthenticated" onCountChange={vi.fn()} onRequireLogin={onRequireLogin} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (0)" }));
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));
    expect(onRequireLogin).toHaveBeenCalledTimes(1);
  });

  it("댓글 작성 성공 시 목록과 개수를 갱신하고 중복 제출을 막는다", async () => {
    const created = { ...page.data.items[0], id: "c2", content: "새 댓글", author: { ...page.data.items[0].author, avatar: "/mina.png" } };
    let resolvePost: ((value: Response) => void) | undefined;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [], nextCursor: null } }), { status: 200 }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolvePost = resolve; }));
    const onCountChange = vi.fn();
    render(<OOTDComments postId="p1" initialCount={0} currentUserId="u1" authStatus="authenticated" onCountChange={onCountChange} onRequireLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (0)" }));
    await screen.findByText("Leave the first comment.");
    fireEvent.change(screen.getByLabelText("Comment content"), { target: { value: " 새 댓글 " } });
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Posting comment" }));
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    resolvePost?.(new Response(JSON.stringify({ success: true, data: created }), { status: 201 }));
    expect(await screen.findByText("새 댓글")).toBeTruthy();
    const photo = screen.getByRole("link", { name: "Mina" }).querySelector("img");
    expect(new URL(photo!.src).searchParams.get("url")).toBe("/mina.png");
    expect(onCountChange).toHaveBeenCalledWith(1);
  });

  it.each([
    ["COMMENT_TOO_FREQUENT", /Too many attempts/],
    ["COMMENT_POST_LIMIT", /10 comments an hour/],
    ["COMMENT_DAILY_LIMIT", /today's comment limit/],
    [undefined, /Could not post the comment/],
  ])("%s 응답은 맞는 안내를 보여 주고 쓰던 댓글을 유지한다", async (code, message) => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, code }), { status: 429 }));
    render(<OOTDComments postId="p1" initialCount={1} currentUserId="u1" authStatus="authenticated" onCountChange={vi.fn()} onRequireLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (1)" }));
    await screen.findByText("멋진 룩이에요");
    fireEvent.change(screen.getByLabelText("Comment content"), { target: { value: "쓰던 댓글" } });
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByDisplayValue("쓰던 댓글")).toBeTruthy();
  });

  it.each([
    ["COMMENT_TOO_FREQUENT", /요청이 너무 잦아요/],
    ["COMMENT_POST_LIMIT", /한 시간에 댓글을 10개까지/],
    ["COMMENT_DAILY_LIMIT", /오늘 쓸 수 있는 댓글을 모두/],
  ])("%s 안내를 한국어로도 보여 준다", async (code, message) => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, code }), { status: 429 }));
    render(<LanguageProvider initialLocale="ko"><OOTDComments postId="p1" initialCount={1} currentUserId="u1" authStatus="authenticated" onCountChange={vi.fn()} onRequireLogin={vi.fn()} /></LanguageProvider>);
    fireEvent.click(screen.getByRole("button", { name: "댓글 펼치기 (1)" }));
    await screen.findByText("멋진 룩이에요");
    fireEvent.change(screen.getByLabelText("댓글 내용"), { target: { value: "쓰던 댓글" } });
    fireEvent.click(screen.getByRole("button", { name: "댓글 작성" }));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("다음 시작점이던 댓글을 지우면 남은 마지막 댓글부터 이어 받는다", async () => {
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    const older = { ...page.data.items[0], id: "c0", content: "마지막" };
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [page.data.items[0], older], nextCursor: "c0" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [{ ...older, id: "c-1", content: "더 오래된 댓글" }], nextCursor: null } }), { status: 200 }));
    render(<OOTDComments postId="p1" initialCount={3} currentUserId="u1" authStatus="authenticated" onCountChange={vi.fn()} onRequireLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (3)" }));
    await screen.findByText("마지막");
    fireEvent.click(screen.getAllByRole("button", { name: /Delete/ })[1]!);
    await waitFor(() => expect(screen.queryByText("마지막")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Load earlier comments" }));
    expect(await screen.findByText("더 오래된 댓글")).toBeTruthy();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/ootd/p1/comments?cursor=c1");
  });

  it("삭제 실패 시 댓글을 유지하고 성공 후에만 제거한다", async () => {
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: "삭제 실패" }), { status: 500 }));
    render(<OOTDComments postId="p1" initialCount={1} currentUserId="u1" authStatus="authenticated" onCountChange={vi.fn()} onRequireLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (1)" }));
    await screen.findByText("멋진 룩이에요");
    fireEvent.click(screen.getByRole("button", { name: "Mina — Delete" }));
    expect(await screen.findByText("Could not delete the comment.")).toBeTruthy();
    expect(screen.queryByText("삭제 실패")).toBeNull();
    expect(screen.getByText("멋진 룩이에요")).toBeTruthy();
  });

  it("이전 댓글을 중복 없이 이어 붙인다", async () => {
    const older = { ...page.data.items[0], id: "c0", content: "이전 댓글", isMine: false };
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [page.data.items[0], older], nextCursor: null } }), { status: 200 }));
    render(<OOTDComments postId="p1" initialCount={2} authStatus="unauthenticated" onCountChange={vi.fn()} onRequireLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand comments (2)" }));
    await screen.findByText("멋진 룩이에요");
    fireEvent.click(screen.getByRole("button", { name: "Load earlier comments" }));
    expect(await screen.findByText("이전 댓글")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText("멋진 룩이에요")).toHaveLength(1));
  });
});
