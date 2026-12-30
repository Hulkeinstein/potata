import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HeartButton } from "./HeartButton";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated" }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("비회원이 찜을 누른 시점의 검색어와 페이지로 돌아간다", () => {
  vi.stubGlobal("confirm", () => true);
  render(<HeartButton productId="p1" />);
  window.history.replaceState(null, "", "/search?q=hoodie&page=2");
  fireEvent.click(screen.getByRole("button"));
  expect(push).toHaveBeenCalledWith("/login?callbackUrl=%2Fsearch%3Fq%3Dhoodie%26page%3D2");
});
