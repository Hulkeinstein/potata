import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OOTDFeedCard } from "./OOTDFeedCard";

it.each(["mina", null])("handle이 %s일 때 사진이 없으면 기본 그림을 표시한다", (handle) => {
  const item = {
    id: "p1", imageUrls: [], caption: null, createdAt: "2026-08-21T00:00:00Z",
    products: [], likeCount: 0, commentCount: 0, isLiked: false,
  };
  const card = (avatar: string | null) => (
    <OOTDFeedCard item={{ ...item, author: { id: "u1", name: "Mina", handle, avatar } }}
      isMine={false} authStatus="unauthenticated" onLike={vi.fn()} onDelete={vi.fn()}
      onRequireLogin={vi.fn()} onCommentCountChange={vi.fn()} />
  );
  const { container, rerender } = render(card(null));
  expect(screen.getByRole("img", { name: "Profile photo" }).localName).toBe("svg");
  expect(container.querySelector("img")).toBeNull();
  rerender(card("/mina.png"));
  const photo = screen.getByRole<HTMLImageElement>("img", { name: "Profile photo" });
  expect(new URL(photo.src).searchParams.get("url")).toBe("/mina.png");
});
