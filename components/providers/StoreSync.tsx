"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useWishlistStore } from "@/store/wishlist-store";
import { useCartStore } from "@/store/cart-store";
import { useStudioStore } from "@/store/studio-store";
import { mergeGuestCart } from "@/lib/merge-guest-cart";
import type { ApiResponse, WishlistGetData, CartGetData, RecentsGetData } from "@/types";

/** Account-owned caches never become anonymous carts. Transfers persist a replacement
 * snapshot before PUT, so retrying an ambiguous network failure cannot add twice. */
export function StoreSync() {
    const { status, data: session } = useSession();
    const userId = status === "authenticated" ? session?.user?.id : undefined;
    const identity = status === "loading" ? "loading" : userId ?? "guest";
    const [retry, setRetry] = useState(0);

    useEffect(() => {
        const retrySync = () => setRetry((value) => value + 1);
        window.addEventListener("online", retrySync);
        return () => window.removeEventListener("online", retrySync);
    }, []);

    useEffect(() => {
        if (status === "loading") return;
        const controller = new AbortController();
        const active = () => !controller.signal.aborted;
        let ready = false;
        let writing = false;
        let applyingServer = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const options = { signal: controller.signal };
        const readCart = async () => {
            const res = await fetch("/api/cart", options);
            if (!res.ok) throw new Error("Cart load failed");
            const json = await res.json() as ApiResponse<CartGetData>;
            if (!json.success || !json.data) throw new Error("Cart load failed");
            return json.data.items;
        };
        const saveCart = async () => {
            if (writing) return;
            writing = true;
            try {
                // Bound retries under continuous editing. A pending snapshot survives reload/online.
                for (let attempt = 0; attempt < 3 && active(); attempt++) {
                    const state = useCartStore.getState();
                    if (state.ownerId !== userId) return;
                    const snapshot = state.items;
                    state.setOwnership(userId!, snapshot, "replace");
                    const res = await fetch("/api/cart", {
                        ...options, method: "PUT", headers: { "content-type": "application/json" },
                        body: JSON.stringify({ items: snapshot.map((item) => ({
                            productId: item.product.id, size: item.size ?? "", color: item.color ?? "", quantity: item.quantity,
                        })) }),
                    });
                    if (!res.ok) throw new Error("Cart save failed");
                    const result = await res.json() as ApiResponse<unknown>;
                    if (!result.success) throw new Error("Cart save failed");
                    if (!active()) return;
                    const normalized = await readCart();
                    if (!active()) return;
                    const latest = useCartStore.getState();
                    if (latest.ownerId !== userId) return;
                    if (latest.items !== snapshot) continue;
                    applyingServer = true;
                    latest.setOwnership(userId!, normalized);
                    applyingServer = false;
                    return;
                }
            } finally {
                writing = false;
            }
        };
        const unsubscribe = useCartStore.subscribe((state, previous) => {
            if (applyingServer || !ready || !userId || !active() || state.ownerId !== userId || state.items === previous.items) return;
            state.setOwnership(userId, state.items, "replace");
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                void saveCart().catch(() => {
                    if (active()) console.warn("[StoreSync] Cart sync pending; retry on reconnect or reload.");
                });
            }, 600);
        });

        void (async () => {
            if (!useCartStore.getState().hasHydrated) await useCartStore.persist.rehydrate();
            if (!active()) return;
            const cart = useCartStore.getState();
            if (!userId) {
                if (cart.ownerId !== null) cart.setOwnership(null, []);
                useWishlistStore.getState().loadFromServer([]);
                useStudioStore.getState().loadRecentsFromServer([]);
                try { localStorage.removeItem("wishlist-storage"); } catch { /* Storage unavailable. */ }
                return;
            }
            // Claim the anonymous cart before network I/O. Failure binds it to this
            // account; signing out or switching accounts discards it, never re-merges it.
            if (cart.ownerId === null) {
                cart.setOwnership(userId, cart.items, cart.items.length ? "merge" : "none");
            } else if (cart.ownerId !== userId) {
                cart.setOwnership(userId, []);
                useWishlistStore.getState().loadFromServer([]);
                useStudioStore.getState().loadRecentsFromServer([]);
            }
            void (async () => {
                try {
                    const res = await fetch("/api/wishlist", options);
                    const json = await res.json() as ApiResponse<WishlistGetData>;
                    if (active() && res.ok && json.success && json.data) useWishlistStore.getState().loadFromServer(json.data.productIds);
                } catch { /* Reload/reconnect retries. */ }
            })();
            void (async () => {
                try {
                    const res = await fetch("/api/recents", options);
                    const json = await res.json() as ApiResponse<RecentsGetData>;
                    if (active() && res.ok && json.success && json.data) useStudioStore.getState().loadRecentsFromServer(json.data.productIds);
                } catch { /* Reload/reconnect retries. */ }
            })();
            try {
                const beforeLoad = useCartStore.getState().items;
                const server = await readCart();
                if (!active()) return;
                const current = useCartStore.getState();
                if (current.transfer === "merge") {
                    current.setOwnership(userId, mergeGuestCart(server, current.items), "replace");
                    await saveCart();
                } else if (current.transfer === "replace") {
                    await saveCart();
                } else {
                    if (current.items !== beforeLoad) {
                        // Preserve edits made while the initial GET was in flight.
                        const itemKey = (item: typeof server[number]) => JSON.stringify([item.product.id, item.size ?? "", item.color ?? ""]);
                        const next = new Map(server.map((item) => [itemKey(item), item]));
                        const before = new Map(beforeLoad.map((item) => [itemKey(item), item]));
                        const edited = new Map(current.items.map((item) => [itemKey(item), item]));
                        for (const [key, item] of before) {
                            if (!edited.has(key)) next.delete(key);
                            else if (edited.get(key)!.quantity !== item.quantity) next.set(key, edited.get(key)!);
                        }
                        for (const [key, item] of edited) {
                            if (!before.has(key)) {
                                const existing = next.get(key);
                                next.set(key, existing ? { ...existing, quantity: existing.quantity + item.quantity } : item);
                            }
                        }
                        current.setOwnership(userId, [...next.values()], "replace");
                        await saveCart();
                    } else current.setOwnership(userId, server);
                }
                if (active()) ready = true;
            } catch {
                if (active()) console.warn("[StoreSync] Cart sync pending; retry on reconnect or reload.");
            }
        })();

        return () => {
            controller.abort();
            if (timer) clearTimeout(timer);
            unsubscribe();
        };
    }, [status, userId, identity, retry]);

    return null;
}
