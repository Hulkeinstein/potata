import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "./page";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

const notification = { id: "n1", type: "COMMENT", readAt: null, createdAt: "2026-08-21T00:00:00Z", actor: { id: "u2", name: "Jin", handle: "jin", avatar: null }, post: { id: "p1", imageUrl: null, caption: "오늘의 룩" } };
const followNotification = { id: "n2", type: "FOLLOW", readAt: null, createdAt: "2026-08-22T00:00:00Z", actor: { id: "u3", name: "Mina", handle: "mina style", avatar: null }, post: null };

describe("NotificationsPage", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("첫 목록 성공 뒤 읽음 처리를 한 번만 실행한다", async () => {
    const onNotificationsRead = vi.fn();
    window.addEventListener("potata:notifications-read", onNotificationsRead);
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [notification], nextCursor: null, unreadCount: 1 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { updatedCount: 1 } }), { status: 200 }));
    render(<NotificationsPage />);
    expect(await screen.findByText(/commented on your look/)).toBeTruthy();
    const entry = screen.getByRole("link", { name: /commented on your look/ });
    expect(entry.firstElementChild?.matches('svg[aria-hidden="true"]')).toBe(true);
    expect(entry.querySelector("img")).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: "PATCH" });
    expect(screen.queryByText("Unread")).toBeNull();
    expect(onNotificationsRead).toHaveBeenCalledOnce();
    window.removeEventListener("potata:notifications-read", onNotificationsRead);
  });

  it("읽음 처리 실패 시 읽지 않음 상태와 재시도 버튼을 유지한다", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [notification], nextCursor: null, unreadCount: 1 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { updatedCount: 1 } }), { status: 200 }));
    render(<NotificationsPage />);
    expect(await screen.findByRole("button", { name: "Retry marking all as read" })).toBeTruthy();
    expect(screen.getByText("Unread")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry marking all as read" }));
    await waitFor(() => expect(screen.queryByText("Unread")).toBeNull());
  });

  it("목록 실패 후 재시도할 수 있고 빈 상태를 표시한다", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: "오류" }), { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [], nextCursor: null, unreadCount: 0 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { updatedCount: 0 } }), { status: 200 }));
    render(<NotificationsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reload notifications" }));
    expect(await screen.findByText("No notifications yet.")).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: "PATCH" });
  });

  it("팔로우 알림을 공개 프로필 링크로 표시한다", async () => {
    const withPhoto = { ...followNotification, actor: { ...followNotification.actor, avatar: "/mina.png" } };
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [withPhoto], nextCursor: null, unreadCount: 1 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { updatedCount: 1 } }), { status: 200 }));

    render(<NotificationsPage />);

    const link = await screen.findByRole("link", { name: /Mina followed you/ });
    expect(link.getAttribute("href")).toBe("/profile/mina%20style");
    expect(new URL(link.querySelector("img")!.src).searchParams.get("url")).toBe("/mina.png");
    expect(screen.queryByText(/commented on your look|liked your look/)).toBeNull();
  });

  it("handle이 없는 팔로우 알림은 깨진 프로필 링크 없이 표시한다", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [{ ...followNotification, actor: { ...followNotification.actor, handle: null } }], nextCursor: null, unreadCount: 1 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { updatedCount: 1 } }), { status: 200 }));

    render(<NotificationsPage />);

    expect(await screen.findByText((_, element) => element?.tagName === "P" && element.textContent === "Mina followed you.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Mina followed you/ })).toBeNull();
  });
});
