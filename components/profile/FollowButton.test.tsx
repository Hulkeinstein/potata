import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ProfilePage from "@/app/profile/[handle]/page";
import { getPublicProfile } from "@/lib/profile";
import FollowButton from "./FollowButton";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const session = vi.hoisted(() => ({ status: "authenticated" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next-auth/react", () => ({ useSession: () => session }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "viewer" } }) }));
vi.mock("@/lib/profile", () => ({ getPublicProfile: vi.fn() }));

afterEach(() => {
  session.status = "authenticated";
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("비회원이 팔로우를 누르면 프로필 주소와 검색 조건을 전달한다", () => {
  session.status = "unauthenticated";
  vi.stubGlobal("confirm", () => true);
  window.history.replaceState(null, "", "/profile/mina?from=feed");
  render(<FollowButton targetUserId="u1" initialFollowing={false} initialCount={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Follow" }));
  expect(router.push).toHaveBeenCalledWith("/login?callbackUrl=%2Fprofile%2Fmina%3Ffrom%3Dfeed");
});

it("팔로우 성공 시 한 번 갱신해 상단과 버튼 옆에 서버의 팔로워 수를 표시한다", async () => {
  const profile = {
    id: "u1", name: "Mina", handle: "mina", avatar: null, posts: [],
    postCount: 0, followerCount: 1, followingCount: 0, isFollowing: false,
  };
  vi.mocked(getPublicProfile).mockResolvedValue(profile);
  const params = Promise.resolve({ handle: "mina" });
  const view = render(await ProfilePage({ params }));
  expect(screen.getAllByText("1")).toHaveLength(2);
  vi.stubGlobal("fetch", async () => Response.json({
    success: true, data: { targetUserId: "u1", following: true, followerCount: 3 },
  }));
  fireEvent.click(screen.getByRole("button", { name: "Follow" }));
  await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  vi.mocked(getPublicProfile).mockResolvedValue({ ...profile, followerCount: 3, isFollowing: true });
  view.rerender(await ProfilePage({ params }));
  expect(screen.getAllByText("3")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Following" })).toBeTruthy();
});

it("팔로우 요청 실패 시 갱신 없이 버튼과 숫자를 복구한다", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ success: false }, { status: 500 }));
  render(<FollowButton targetUserId="u1" initialFollowing={false} initialCount={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Follow" }));
  expect(screen.getByText("2")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Follow" })).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
  expect(router.refresh).not.toHaveBeenCalled();
});
