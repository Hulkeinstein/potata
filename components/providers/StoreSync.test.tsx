import { StrictMode } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreSync } from "./StoreSync";
import { useCartStore } from "@/store/cart-store";
import type { CartItem } from "@/types";

const session = vi.hoisted(() => ({ status: "unauthenticated", data: null as null | { user: { id: string } } }));
vi.mock("next-auth/react", () => ({ useSession: () => session }));
const item = (id: string, quantity = 1, price = 10): CartItem => ({ product: { id, price, name: id } as CartItem["product"], size: "M", color: "Black", quantity });
const response = (items: CartItem[]) => ({ ok: true, json: async () => ({ success: true, data: { items } }) });
let server: CartItem[];
let writes: CartItem[][];
const fetchMock = vi.fn();
function login(id = "a") { session.status = "authenticated"; session.data = { user: { id } }; }
beforeEach(() => {
    localStorage.clear();
    session.status = "unauthenticated"; session.data = null;
    useCartStore.setState({ items: [], ownerId: null, transfer: "none", hasHydrated: true });
    server = []; writes = [];
    fetchMock.mockReset().mockImplementation(async (url, init) => {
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
