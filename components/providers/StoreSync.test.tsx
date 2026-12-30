import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreSync } from "./StoreSync";
import { clearCartForSignOut, holdCart, readHeldCart, useCartStore } from "@/store/cart-store";
import type { CartItem } from "@/types";

const session = vi.hoisted(() => ({ status: "unauthenticated", data: null as null | { user: { id: string } } }));
const getSessionMock = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ useSession: () => session, getSession: getSessionMock }));
vi.mock("next/navigation", () => ({
    usePathname: () => "/shop",
    useSearchParams: () => new URLSearchParams("page=2&sort=new"),
}));
vi.mock("next/link", () => ({ default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => <a href={href}>{children}</a> }));
const item = (id: string, quantity = 1, price = 10): CartItem => ({ product: { id, price, name: id } as CartItem["product"], size: "M", color: "Black", quantity });
const response = (items: CartItem[]) => ({ ok: true, json: async () => ({ success: true, data: { items } }) });
let server: CartItem[];
let writes: CartItem[][];
let ended: boolean; // the server no longer accepts this browser's sign-in
function logout() { session.status = "unauthenticated"; session.data = null; }
const ids = (items: CartItem[]) => items.map((line) => line.product.id);
const fetchMock = vi.fn();
function login(id = "a") { session.status = "authenticated"; session.data = { user: { id } }; }
beforeEach(() => {
    localStorage.clear();
    session.status = "unauthenticated"; session.data = null;
    useCartStore.setState({ items: [], ownerId: null, transfer: "none", hasHydrated: true });
    server = []; writes = []; ended = false;
    getSessionMock.mockReset().mockResolvedValue(null);
    fetchMock.mockReset().mockImplementation(async (url, init) => {
        if (ended) return { ok: false, status: 401, json: async () => ({ success: false }) };
        if (url !== "/api/cart") return { ok: true, json: async () => ({ success: true, data: { productIds: [] } }) };
        if (init?.method === "PUT") {
            const lines = JSON.parse(init.body).items as { productId: string; quantity: number }[];
            server = lines.map((line) => item(line.productId, Math.min(5, line.quantity), 20));
            writes.push(server);
        }
        return response(server);
    });
    vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); });

describe("guest cart ownership and transfer", () => {
    it("keeps guest cart on initial unauthenticated render and remount", async () => {
        useCartStore.getState().addItem(item("guest"));
        const view = render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().items).toHaveLength(1));
        view.unmount(); render(<StoreSync />);
        expect(useCartStore.getState().items[0].product.id).toBe("guest");
        expect(writes).toHaveLength(0);
    });
    it("rehydrates explicitly owned guest storage after a browser reload", async () => {
        useCartStore.getState().addItem(item("guest"));
        const snapshot = localStorage.getItem("cart-storage")!;
        useCartStore.setState({ items: [], ownerId: null, hasHydrated: false });
        localStorage.setItem("cart-storage", snapshot);
        render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().hasHydrated).toBe(true));
        expect(useCartStore.getState().items[0]?.product.id).toBe("guest");
    });
    it("merges matching options once, reloads server-normalized prices/stock, and does not merge again on remount", async () => {
        useCartStore.getState().addItem(item("same", 4));
        server = [item("same", 3, 20), item("server")];
        login();
        const view = render(<StrictMode><StoreSync /></StrictMode>);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(writes).toHaveLength(1);
        expect(useCartStore.getState().items[0]).toMatchObject({ quantity: 5, product: { price: 20 } });
        view.unmount(); render(<StoreSync />);
        await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === "/api/cart").length).toBeGreaterThan(2));
        expect(writes).toHaveLength(1);
    });
    it("discards an account cache on logout but preserves newly added guest items", async () => {
        useCartStore.getState().setOwnership("a", [item("private")]);
        const view = render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().items).toEqual([]));
        useCartStore.getState().addItem(item("new-guest"));
        login("b"); view.rerender(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0].map((line) => line.product.id)).toEqual(["new-guest"]);
    });
    it("does not import another account cache when switching directly", async () => {
        useCartStore.getState().setOwnership("a", [item("private")]);
        server = [item("b-only")]; login("b");
        render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().items[0]?.product.id).toBe("b-only"));
        expect(writes).toHaveLength(0);
    });
    it("retries a PUT with unknown result as a replacement, never adding the guest quantity twice", async () => {
        useCartStore.getState().addItem(item("same", 2)); server = [item("same", 1)]; login();
        let fail = true;
        const implementation = fetchMock.getMockImplementation()!;
        fetchMock.mockImplementation(async (...args) => {
            const result = await implementation(...args);
            if (args[1]?.method === "PUT" && fail) { fail = false; throw Error("lost response"); }
            return result;
        });
        const view = render(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(useCartStore.getState().transfer).toBe("replace");
        view.unmount(); render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(server[0].quantity).toBe(3);
        expect(writes).toHaveLength(2);
    });
    it("ignores stale account GET after logout", async () => {
        let resolve!: (value: ReturnType<typeof response>) => void;
        fetchMock.mockImplementation((url) => url === "/api/cart" ? new Promise((r) => { resolve = r; }) : Promise.resolve({ ok: true, json: async () => ({ success: true, data: { productIds: [] } }) }));
        login(); const view = render(<StoreSync />);
        await waitFor(() => expect(resolve).toBeTypeOf("function"));
        session.status = "unauthenticated"; session.data = null; view.rerender(<StoreSync />);
        await act(async () => { resolve(response([item("private")])); });
        expect(useCartStore.getState().ownerId).toBeNull();
        expect(useCartStore.getState().items).toEqual([]);
    });
    it.each([["still accepted", false], ["already refused", true]])("keeps the saved cart when signing out during the initial GET (writes %s)", async (_label, refused) => {
        let resolve!: () => void;
        useCartStore.getState().setOwnership("a", [item("saved")]); server = [item("saved")]; login();
        const implementation = fetchMock.getMockImplementation()!;
        let first = true;
        fetchMock.mockImplementation((...args) => {
            if (args[0] === "/api/cart" && !args[1]?.method && first) { first = false; return new Promise((r) => { resolve = () => r(response([item("saved")])); }); }
            return implementation(...args);
        });
        const view = render(<StoreSync />);
        await waitFor(() => expect(resolve).toBeTypeOf("function"));
        clearCartForSignOut(); ended = refused; // the screen still shows the member until signOut() finishes
        await act(async () => { resolve(); });
        expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(0);
        expect(useCartStore.getState().ownerId).toBeNull();
        logout(); view.rerender(<StoreSync />);
        await act(async () => {});
        expect(readHeldCart()).toBeNull();
        ended = false; login(); view.rerender(<StoreSync />);
        await waitFor(() => expect(ids(useCartStore.getState().items)).toEqual(["saved"]));
        expect(ids(server)).toEqual(["saved"]);
        expect(writes).toHaveLength(0);
    });
    it("keeps items added on another device when a held cart is restored", async () => {
        holdCart({ ownerId: "a", items: [item("held", 3)], transfer: "replace" });
        server = [item("held", 1), item("other-device")]; login();
        render(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0].map((line) => [line.product.id, line.quantity])).toEqual([["held", 3], ["other-device", 1]]);
    });
    it("keeps items added on another device when the first load after restoring fails", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        holdCart({ ownerId: "a", items: [item("held")], transfer: "replace" });
        server = [item("other-device")]; login();
        const implementation = fetchMock.getMockImplementation()!;
        let first = true;
        fetchMock.mockImplementation(async (...args) => {
            if (args[0] === "/api/cart" && first) { first = false; throw Error("offline"); }
            return implementation(...args);
        });
        render(<StoreSync />);
        await waitFor(() => expect(console.warn).toHaveBeenCalledOnce());
        await act(async () => { window.dispatchEvent(new Event("online")); });
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(ids(writes[0])).toEqual(["held", "other-device"]);
        expect(readHeldCart()).toBeNull();
        vi.mocked(console.warn).mockRestore();
    });
    it("drops a held cart when this browser still shows another member's unsaved cart", async () => {
        holdCart({ ownerId: "a", items: [item("held")], transfer: "replace" });
        useCartStore.getState().setOwnership("b", [item("b-unsaved")], "replace");
        server = [item("a-saved")]; login();
        render(<StoreSync />);
        await waitFor(() => expect(ids(useCartStore.getState().items)).toEqual(["a-saved"]));
        expect(readHeldCart()).toBeNull();
        expect(writes).toHaveLength(0);
    });
    it("does not bring back an item removed while a restored cart is loading", async () => {
        let resolve!: () => void;
        holdCart({ ownerId: "a", items: [item("removed"), item("kept")], transfer: "replace" });
        server = [item("removed"), item("kept")]; login();
        const implementation = fetchMock.getMockImplementation()!;
        let first = true;
        fetchMock.mockImplementation((...args) => {
            if (args[0] === "/api/cart" && first) { first = false; return new Promise((r) => { resolve = () => r(response(server)); }); }
            return implementation(...args);
        });
        render(<StoreSync />);
        await waitFor(() => expect(resolve).toBeTypeOf("function"));
        useCartStore.getState().removeItem(item("removed"));
        await act(async () => { resolve(); });
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(ids(writes[0])).toEqual(["kept"]);
    });
    it("holds this tab's unsaved cart even when another tab has rewritten the stored one", async () => {
        useCartStore.getState().setOwnership("a", [item("unsaved")], "replace");
        localStorage.setItem("cart-storage", JSON.stringify({ state: { items: [item("old")], ownerId: "a", transfer: "none" }, version: 1 }));
        render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().ownerId).toBeNull());
        expect(useCartStore.getState().items).toEqual([]);
        expect(ids(readHeldCart()?.items ?? [])).toEqual(["unsaved"]);
    });
    it("does not ask about the sign-in when the cart fails for another reason", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ success: false }) }));
        login(); render(<StoreSync />);
        await waitFor(() => expect(console.warn).toHaveBeenCalledOnce());
        expect(getSessionMock).not.toHaveBeenCalled();
        expect(screen.queryByRole("status")).toBeNull();
        vi.mocked(console.warn).mockRestore();
    });
    it("preserves guest changes during initial server load", async () => {
        let resolve!: (value: ReturnType<typeof response>) => void;
        useCartStore.getState().addItem(item("first")); login();
        const implementation = fetchMock.getMockImplementation()!;
        let first = true;
        fetchMock.mockImplementation((...args) => {
            if (args[0] === "/api/cart" && !args[1]?.method && first) { first = false; return new Promise((r) => { resolve = r; }); }
            return implementation(...args);
        });
        render(<StoreSync />);
        await waitFor(() => expect(resolve).toBeTypeOf("function"));
        useCartStore.getState().addItem(item("late"));
        await act(async () => { resolve(response([])); });
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0].map((line) => line.product.id)).toEqual(["first", "late"]);
    });
    it("keeps edits to an account cart made during the initial GET", async () => {
        let resolve!: (value: ReturnType<typeof response>) => void;
        useCartStore.getState().setOwnership("a", [item("old", 1)]); login();
        const implementation = fetchMock.getMockImplementation()!;
        let first = true;
        fetchMock.mockImplementation((...args) => {
            if (args[0] === "/api/cart" && !args[1]?.method && first) { first = false; return new Promise((r) => { resolve = r; }); }
            return implementation(...args);
        });
        render(<StoreSync />);
        await waitFor(() => expect(resolve).toBeTypeOf("function"));
        useCartStore.getState().updateQuantity(item("old"), 1);
        useCartStore.getState().addItem(item("late"));
        await act(async () => { resolve(response([item("old", 1), item("server")])); });
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(server).toEqual(expect.arrayContaining([expect.objectContaining({ product: expect.objectContaining({ id: "old" }), quantity: 2 }), expect.objectContaining({ product: expect.objectContaining({ id: "server" }) }), expect.objectContaining({ product: expect.objectContaining({ id: "late" }) })]));
    });
    it("serializes edits made during transfer PUT instead of losing them to its GET", async () => {
        let release!: () => void;
        useCartStore.getState().addItem(item("first")); login();
        const implementation = fetchMock.getMockImplementation()!;
        let hold = true;
        fetchMock.mockImplementation(async (...args) => {
            const result = await implementation(...args);
            if (args[1]?.method === "PUT" && hold) { hold = false; await new Promise<void>((resolve) => { release = resolve; }); }
            return result;
        });
        render(<StoreSync />);
        await waitFor(() => expect(release).toBeTypeOf("function"));
        useCartStore.getState().addItem(item("late"));
        await act(async () => { release(); });
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(server.map((line) => line.product.id)).toEqual(["first", "late"]);
        expect(writes).toHaveLength(2);
    });
    it("does not echo normalized server responses back into another PUT", async () => {
        login();
        render(<StoreSync />);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/cart", expect.anything()));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        useCartStore.getState().addItem(item("new"));
        await waitFor(() => expect(writes).toHaveLength(1), { timeout: 1500 });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 750)); });
        expect(writes).toHaveLength(1);
    });
    it("reconnect retries a pending transfer without a duplicate merge", async () => {
        useCartStore.getState().addItem(item("same", 2)); server = [item("same", 1)]; login();
        const implementation = fetchMock.getMockImplementation()!;
        let fail = true;
        fetchMock.mockImplementation((...args) => {
            if (args[0] === "/api/cart" && fail) return Promise.reject(Error("offline"));
            return implementation(...args);
        });
        render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("merge"));
        fail = false;
        await act(async () => { window.dispatchEvent(new Event("online")); });
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(server[0].quantity).toBe(3);
    });
    it("clears ownerless legacy persistence rather than importing unknown account data", async () => {
        localStorage.setItem("cart-storage", JSON.stringify({ state: { items: [item("unknown")] }, version: 0 }));
        useCartStore.setState({ hasHydrated: false });
        // Resetting in-memory state writes storage, so set the legacy snapshot last.
        localStorage.setItem("cart-storage", JSON.stringify({ state: { items: [item("unknown")] }, version: 0 }));
        render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().hasHydrated).toBe(true));
        expect(useCartStore.getState().items).toEqual([]);
    });
});

describe("cart kept across a sign-in that ended without signing out", () => {
    const NOTICE = "Your sign-in has ended. Please sign in again.";
    const CART_NOTICE = `${NOTICE} Sign in with the same account to keep the items in your cart.`;

    it("shows one notice, hides the cart while signed out, and saves it when the same member signs in again", async () => {
        login("a");
        const view = render(<StoreSync />);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/cart", expect.anything()));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        ended = true;
        useCartStore.getState().addItem(item("kept", 2));
        await waitFor(() => expect(getSessionMock).toHaveBeenCalledOnce(), { timeout: 1500 });
        await waitFor(() => expect(screen.getAllByRole("status")).toHaveLength(1));
        expect(screen.getByRole("status").textContent).toContain(CART_NOTICE);
        expect(screen.getByRole("link", { name: "Login" }).getAttribute("href")).toBe("/login?callbackUrl=%2Fshop%3Fpage%3D2%26sort%3Dnew");
        expect(writes).toHaveLength(0);

        logout(); view.rerender(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().ownerId).toBeNull());
        expect(useCartStore.getState().items).toEqual([]);
        expect(localStorage.getItem("cart-storage")).not.toContain("kept");
        expect(readHeldCart()).toMatchObject({ ownerId: "a", transfer: "replace" });

        ended = false; login("a"); view.rerender(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0]).toEqual([expect.objectContaining({ product: expect.objectContaining({ id: "kept" }), quantity: 2 })]);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(readHeldCart()).toBeNull();
        expect(screen.queryByRole("status")).toBeNull();
        expect(getSessionMock).toHaveBeenCalledOnce();
    });
    it("discards the kept cart when another member signs in", async () => {
        useCartStore.getState().setOwnership("a", [item("private")], "replace");
        const view = render(<StoreSync />);
        await waitFor(() => expect(readHeldCart()).not.toBeNull());
        server = [item("b-only")]; login("b"); view.rerender(<StoreSync />);
        await waitFor(() => expect(ids(useCartStore.getState().items)).toEqual(["b-only"]));
        expect(readHeldCart()).toBeNull();
        expect(writes).toHaveLength(0);
        logout(); view.rerender(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().ownerId).toBeNull());
        login("a"); view.rerender(<StoreSync />);
        await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === "/api/cart").length).toBeGreaterThan(1));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(writes).toHaveLength(0);
    });
    it("keeps nothing after an explicit sign-out, even with an unsaved cart", async () => {
        useCartStore.getState().setOwnership("a", [item("private")], "replace");
        clearCartForSignOut();
        render(<StoreSync />);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(readHeldCart()).toBeNull();
        expect(useCartStore.getState()).toMatchObject({ ownerId: null, items: [], transfer: "none" });
    });
    it("keeps nothing when another tab already cleared the stored cart by signing out", async () => {
        ended = true; login("a");
        useCartStore.getState().setOwnership("a", [item("private")], "replace");
        const view = render(<StoreSync />);
        await waitFor(() => expect(getSessionMock).toHaveBeenCalled());
        // Another tab signs out: storage is emptied while this tab still holds the unsaved cart in memory.
        localStorage.setItem("cart-storage", JSON.stringify({ state: { items: [], ownerId: null, transfer: "none" }, version: 1 }));
        logout(); view.rerender(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().ownerId).toBeNull());
        expect(useCartStore.getState().items).toEqual([]);
        expect(readHeldCart()).toBeNull();
    });
    it("clears a kept cart on an explicit sign-out", () => {
        localStorage.setItem("cart-held", JSON.stringify({ ownerId: "a", items: [item("private")], transfer: "replace" }));
        clearCartForSignOut();
        expect(readHeldCart()).toBeNull();
    });
    it("keeps the cart when the sign-in page is the first to learn that the sign-in ended", async () => {
        server = [item("server")];
        useCartStore.getState().setOwnership("a", [item("server"), item("unsaved")], "replace");
        const view = render(<StoreSync />);
        await waitFor(() => expect(readHeldCart()).not.toBeNull());
        expect(useCartStore.getState().items).toEqual([]);
        expect(getSessionMock).not.toHaveBeenCalled();
        expect(screen.queryByRole("status")).toBeNull();
        login("a"); view.rerender(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(ids(writes[0])).toEqual(["server", "unsaved"]);
    });
    it("does not keep an account cart that was already saved", async () => {
        useCartStore.getState().setOwnership("a", [item("saved")]);
        render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().items).toEqual([]));
        expect(readHeldCart()).toBeNull();
    });
    it("adds items picked while signed out to the kept cart of the same member", async () => {
        useCartStore.getState().setOwnership("a", [item("kept", 1)], "replace");
        const view = render(<StoreSync />);
        await waitFor(() => expect(readHeldCart()).not.toBeNull());
        useCartStore.getState().addItem(item("kept", 1));
        useCartStore.getState().addItem(item("guest"));
        login("a"); view.rerender(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0]).toEqual([expect.objectContaining({ quantity: 2 }), expect.objectContaining({ product: expect.objectContaining({ id: "guest" }) })]);
    });
    it("merges a kept guest transfer into the server cart once", async () => {
        useCartStore.getState().setOwnership("a", [item("same", 2)], "merge");
        const view = render(<StoreSync />);
        await waitFor(() => expect(readHeldCart()).toMatchObject({ transfer: "merge" }));
        server = [item("same", 1)]; login("a"); view.rerender(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(server[0].quantity).toBe(3);
        view.unmount(); render(<StoreSync />);
        await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === "/api/cart").length).toBeGreaterThan(3));
        expect(writes).toHaveLength(1);
    });
    it("does not restore a kept cart twice when the first save fails", async () => {
        useCartStore.getState().setOwnership("a", [item("kept", 2)], "replace");
        const view = render(<StoreSync />);
        await waitFor(() => expect(readHeldCart()).not.toBeNull());
        const implementation = fetchMock.getMockImplementation()!;
        let fail = true;
        fetchMock.mockImplementation((...args) => args[0] === "/api/cart" && fail ? Promise.reject(Error("offline")) : implementation(...args));
        login("a"); view.rerender(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState()).toMatchObject({ ownerId: "a", transfer: "replace" }));
        fail = false; view.unmount(); render(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(server.map((line) => line.quantity)).toEqual([2]);
        expect(readHeldCart()).toBeNull();
    });
    it("closes the cart drawer so that the notice is not covered", async () => {
        ended = true; login("a"); useCartStore.getState().openCart();
        render(<StoreSync />);
        await waitFor(() => expect(screen.getByRole("status").textContent).toContain(NOTICE));
        expect(useCartStore.getState().isOpen).toBe(false);
    });
    it("tells a member without unsaved items only to sign in again, and can be dismissed", async () => {
        ended = true; login("a");
        render(<StoreSync />);
        await waitFor(() => expect(screen.getByRole("status").textContent).toContain(NOTICE));
        expect(screen.getByRole("status").textContent).not.toContain("cart");
        fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
        expect(screen.queryByRole("status")).toBeNull();
    });
    it("shows no notice when the server still accepts the sign-in", async () => {
        ended = true; login("a"); getSessionMock.mockResolvedValue({ user: { id: "a" } });
        render(<StoreSync />);
        await waitFor(() => expect(getSessionMock).toHaveBeenCalledOnce());
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(screen.queryByRole("status")).toBeNull();
    });
    it("does not call the sign-in ended when the server cannot be asked", async () => {
        const unhandled = vi.fn();
        process.on("unhandledRejection", unhandled);
        getSessionMock.mockRejectedValue(new TypeError("Cannot read properties of null"));
        ended = true; login("a");
        useCartStore.getState().setOwnership("a", [item("unsaved")], "replace");
        render(<StoreSync />);
        await waitFor(() => expect(getSessionMock).toHaveBeenCalledOnce());
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        process.off("unhandledRejection", unhandled);
        expect(unhandled).not.toHaveBeenCalled();
        expect(screen.queryByRole("status")).toBeNull();
        expect(useCartStore.getState()).toMatchObject({ ownerId: "a", transfer: "replace" });
        expect(ids(useCartStore.getState().items)).toEqual(["unsaved"]);
    });
    it("ignores a malformed kept cart", async () => {
        localStorage.setItem("cart-held", JSON.stringify({ ownerId: "a", items: "x", transfer: "replace" }));
        expect(readHeldCart()).toBeNull();
        localStorage.setItem("cart-held", "{");
        expect(readHeldCart()).toBeNull();
    });
});

describe("cart while the sign-in cannot be checked", () => {
    const unavailable = async () => ({ ok: false, status: 503, json: async () => { throw new SyntaxError("Unexpected token"); } });

    it("keeps an unsaved cart when /api/cart answers 5xx and saves it on the next attempt", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const working = fetchMock.getMockImplementation()!;
        fetchMock.mockImplementation(unavailable);
        useCartStore.getState().addItem(item("picked", 2));
        login("a"); render(<StoreSync />);
        await waitFor(() => expect(console.warn).toHaveBeenCalledOnce());
        expect(getSessionMock).not.toHaveBeenCalled();
        expect(screen.queryByRole("status")).toBeNull();
        expect(useCartStore.getState()).toMatchObject({ ownerId: "a", transfer: "merge" });
        expect(ids(useCartStore.getState().items)).toEqual(["picked"]);
        expect(localStorage.getItem("cart-storage")).toContain("picked");
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(fetchMock.mock.calls.filter(([url]) => url === "/api/cart")).toHaveLength(1); // 저절로 다시 요청하지 않는다

        fetchMock.mockImplementation(working);
        act(() => { window.dispatchEvent(new Event("online")); });
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0]).toEqual([expect.objectContaining({ product: expect.objectContaining({ id: "picked" }), quantity: 2 })]);
        vi.mocked(console.warn).mockRestore();
    });

    it("keeps what was not saved when the screen loses its session, and brings it back after a reload", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const working = fetchMock.getMockImplementation()!;
        server = [item("saved")];
        login("a");
        const view = render(<StoreSync />);
        await waitFor(() => expect(ids(useCartStore.getState().items)).toEqual(["saved"]));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

        // 확인하지 못하는 동안: 저장은 5xx로 실패하고, 화면의 session은 비워진다.
        fetchMock.mockImplementation(unavailable);
        useCartStore.getState().addItem(item("unsaved"));
        await waitFor(() => expect(console.warn).toHaveBeenCalled(), { timeout: 1500 });
        logout(); view.rerender(<StoreSync />);
        await waitFor(() => expect(useCartStore.getState().ownerId).toBeNull());
        expect(ids(readHeldCart()?.items ?? [])).toEqual(["saved", "unsaved"]);
        expect(screen.queryByRole("status")).toBeNull();
        expect(writes).toHaveLength(0);

        // 새로고침: 메모리의 장바구니는 사라지고 저장 값에서 다시 시작한다.
        view.unmount();
        useCartStore.setState({ items: [], ownerId: null, transfer: "none", hasHydrated: false });
        fetchMock.mockImplementation(working);
        login("a"); render(<StoreSync />);
        await waitFor(() => expect(writes).toHaveLength(1));
        expect(ids(writes[0])).toEqual(["saved", "unsaved"]);
        await waitFor(() => expect(useCartStore.getState().transfer).toBe("none"));
        expect(readHeldCart()).toBeNull();
        vi.mocked(console.warn).mockRestore();
    });
});
