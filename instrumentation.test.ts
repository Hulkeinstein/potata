import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError } from "./instrumentation";

afterEach(() => vi.restoreAllMocks());

describe("onRequestError", () => {
  it("로그인 상태를 확인하지 못한 요청은 다시 기록하지 않는다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    // 묶음이 달라도 알아보는지 보려고 같은 이름의 다른 class로 만든다.
    class SessionCheckUnavailableError extends Error { override name = "SessionCheckUnavailableError"; }

    await onRequestError(
      Object.assign(new SessionCheckUnavailableError("unavailable"), { digest: "2338101645" }),
      { path: "/admin", method: "GET", headers: {} },
      { routerKind: "App Router", routePath: "/admin", routeType: "render", renderSource: "react-server-components", revalidateReason: undefined },
    );

    expect(consoleError).not.toHaveBeenCalled();
  });

  it("route 정보·digest와 안전 필드만 남기고 headers·message는 남기지 않는다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("Key (email)=(owner@potata.example) already exists"), { digest: "2338101645", code: "P2002" });

    await onRequestError(
      error,
      { path: "/products/abc?token=secret-token", method: "POST", headers: { cookie: "authjs.session-token=secret-cookie" } },
      { routerKind: "App Router", routePath: "/api/products/[id]/reviews", routeType: "route", revalidateReason: undefined },
    );

    expect(consoleError).toHaveBeenCalledWith("[request error]", {
      name: "Error",
      code: "P2002",
      method: "POST",
      routePath: "/api/products/[id]/reviews",
      routeType: "route",
      digest: "2338101645",
    });
    const printed = JSON.stringify(consoleError.mock.calls);
    for (const secret of ["owner@potata.example", "secret-token", "secret-cookie", "/products/abc"]) expect(printed).not.toContain(secret);
  });

  it("renderSource가 있으면 남기고 Error가 아닌 값도 처리한다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await onRequestError(
      "plain string failure",
      { path: "/", method: "GET", headers: {} },
      { routerKind: "App Router", routePath: "/", routeType: "render", renderSource: "server-rendering", revalidateReason: undefined },
    );

    expect(consoleError).toHaveBeenCalledWith("[request error]", {
      name: "string",
      method: "GET",
      routePath: "/",
      routeType: "render",
      renderSource: "server-rendering",
    });
  });
});
