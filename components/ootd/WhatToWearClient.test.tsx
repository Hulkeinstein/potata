import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WhatToWearClient } from "./WhatToWearClient";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated", data: null }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("비회원이 룩 올리기를 누르면 현재 피드 주소를 로그인에 전달한다", async () => {
  vi.stubGlobal("confirm", () => true);
  vi.stubGlobal("fetch", async () => Response.json({ success: true, data: { items: [] } }));
  window.history.replaceState(null, "", "/what-to-wear?page=2");
  render(<WhatToWearClient products={[]} />);
  await screen.findByText("No posts yet.");
  fireEvent.click(screen.getByRole("button", { name: "Post My Look" }));
  expect(push).toHaveBeenCalledWith("/login?callbackUrl=%2Fwhat-to-wear%3Fpage%3D2");
});
