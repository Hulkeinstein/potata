import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { getPublicProfile } from "@/lib/profile";
import ProfilePage from "./page";

vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@/components/profile/FollowButton", () => ({ default: () => null }));
vi.mock("@/lib/profile", () => ({ getPublicProfile: vi.fn() }));

it.each([null, "/mina.png"])("공개 프로필은 사진이 %s여도 기본 그림만 표시한다", async (avatar) => {

  vi.mocked(getPublicProfile).mockResolvedValue({
    id: "u1", name: "Mina", handle: "mina", avatar, posts: [],
    postCount: 0, followerCount: 0, followingCount: 0, isFollowing: false,
  });
  const { container } = render(await ProfilePage({ params: Promise.resolve({ handle: "mina" }) }));
  expect(screen.getByRole("img", { name: "Mina" }).localName).toBe("svg");
  expect(container.querySelector("img")).toBeNull();
});
