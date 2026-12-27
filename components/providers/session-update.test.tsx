import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SessionProvider, useSession } from "next-auth/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// next-auth client는 mock하지 않는다 — 갱신 응답의 형식에 따라 화면 상태가 어떻게 되는지 본다.
const done = vi.fn();
function Probe() {
  const { status, data, update } = useSession();
  return <button onClick={() => void update({ refreshProfile: true }).then(() => done("ok"), () => done("rejected"))}>{status}:{data?.user?.name}</button>;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("로그인 상태를 확인하지 못한 갱신", () => {
  it("화면은 loading에 머물지 않고 기존 로그인 상태를 유지한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reply = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).endsWith("/csrf") ? reply(200, JSON.stringify({ csrfToken: "t" })) : reply(503, "{}")));
    render(<SessionProvider session={{ user: { id: "u1", email: "mira@example.com", name: "Mira" }, expires: "2999-01-01T00:00:00.000Z" }}><Probe /></SessionProvider>);
    await act(async () => { fireEvent.click(screen.getByRole("button")); });
    await waitFor(() => expect(done).toHaveBeenCalledWith("ok"));
    expect(screen.getByRole("button").textContent).toBe("authenticated:Mira");
  });
});
