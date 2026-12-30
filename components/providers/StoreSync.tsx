"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getSession, useSession } from "next-auth/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { sharedMessages } from "@/lib/i18n/shared-messages";
import { useWishlistStore } from "@/store/wishlist-store";
import { clearHeldCart, holdCart, readHeldCart, useCartStore } from "@/store/cart-store";
import { useStudioStore } from "@/store/studio-store";
import { mergeGuestCart } from "@/lib/merge-guest-cart";
import type { ApiResponse, CartItem, WishlistGetData, CartGetData, RecentsGetData } from "@/types";

// 서버가 이 화면의 로그인을 더 이상 인정하지 않는다는 표시(다른 실패와 구분한다).
const SIGN_IN_ENDED = new Error("Sign-in ended");
const itemKey = (item: CartItem) => JSON.stringify([item.product.id, item.size ?? "", item.color ?? ""]);

/** Account-owned caches never become anonymous carts. Transfers persist a replacement
 * snapshot before PUT, so retrying an ambiguous network failure cannot add twice. */
export function StoreSync() {
    const { status, data: session } = useSession();
    const userId = status === "authenticated" ? session?.user?.id : undefined;
    const identity = status === "loading" ? "loading" : userId ?? "guest";
    const [retry, setRetry] = useState(0);
    const [notice, setNotice] = useState<{ readonly cart: boolean } | null>(null);
    const { locale } = useLanguage();
    const pathname = usePathname();
    const wishlistOwner = useRef<string | undefined>(undefined);

    useLayoutEffect(() => {
        if (status === "loading") return;
        // 장바구니 복구 전이거나 직접 로그아웃한 직후에는 소유자가 이미 비어 있을 수 있다.
        if (!userId || (wishlistOwner.current && wishlistOwner.current !== userId)) {
            useWishlistStore.getState().clear();
        }
        wishlistOwner.current = userId;
        if (!userId) {
            try { useWishlistStore.persist.clearStorage(); } catch { /* 브라우저 저장소 접근이 차단될 수 있다. */ }
        }
    }, [status, userId]);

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
            if (res.status === 401) throw SIGN_IN_ENDED;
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
                    if (res.status === 401) throw SIGN_IN_ENDED;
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
        const reportFailure = (error: unknown) => {
            if (!active()) return;
            if (error !== SIGN_IN_ENDED) {
                console.warn("[StoreSync] Cart sync pending; retry on reconnect or reload.");
                return;
            }
            // 화면에 남은 로그인 상태가 서버와 다르다. 서버에 다시 물어 이 화면의 상태를 맞춘다.
            // 저장하지 못한 장바구니가 있었는지는 상태가 바뀌기 전에 본다(바뀌면 아래에서 따로 보존한다).
            const cart = useCartStore.getState().transfer !== "none";
            // 묻지 못했으면(조회 실패) 로그인이 끝났다고 알리지 않는다 — 장바구니는 그대로 두고 다음 시도를 기다린다.
            void getSession().then((current) => {
                if (current) return;
                setNotice({ cart });
                useCartStore.getState().closeCart(); // 열린 서랍의 배경이 안내를 가린다
            }).catch(() => {});
        };
        const unsubscribe = useCartStore.subscribe((state, previous) => {
            if (applyingServer || !ready || !userId || !active() || state.ownerId !== userId || state.items === previous.items) return;
            state.setOwnership(userId, state.items, "replace");
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                void saveCart().catch(reportFailure);
            }, 600);
        });

        void (async () => {
            if (!useCartStore.getState().hasHydrated) await useCartStore.persist.rehydrate();
            if (!active()) return;
            let cart = useCartStore.getState();
            if (!userId) {
                const own = cart; // 다른 탭이 저장 값을 다시 썼어도 이 탭이 저장하지 못한 것을 잃지 않게 한다
                if (cart.ownerId !== null) {
                    // 직접 로그아웃은 저장 값을 먼저 비운다(clearCartForSignOut). 다른 탭에서 한 것도 여기서 보인다.
                    await useCartStore.persist.rehydrate();
                    if (!active()) return;
                    cart = useCartStore.getState();
                }
                if (cart.ownerId !== null) {
                    // 직접 로그아웃한 것이 아닌데 로그인이 끝났다. 서버에 저장하지 못한 장바구니만 회원 id와 함께 보존하고
                    // 화면에서는 비운다 — 로그인하지 않은 화면에 계정의 장바구니를 보여 주지 않는다.
                    const { items, transfer } = cart.transfer === "none" && own.ownerId === cart.ownerId ? own : cart;
                    if (transfer !== "none") holdCart({ ownerId: cart.ownerId, items, transfer });
                    cart.setOwnership(null, []);
                }
                useStudioStore.getState().loadRecentsFromServer([]);
                return;
            }
            const held = readHeldCart();
            if (held) {
                // 보존해 둔 장바구니는 같은 회원이 다시 로그인했을 때만 되살린다. 그 사이 담은 것이 있으면 합친다.
                if (held.ownerId === userId && cart.ownerId === null) {
                    cart.setOwnership(userId, cart.items.length ? mergeGuestCart(held.items, cart.items) : held.items, held.transfer);
                    cart = useCartStore.getState();
                }
            }
            // 전체를 바꾸는 저장이면 서버 목록과 합칠 때까지 보존분을 남긴다 — 첫 조회가 실패해도 다음 시도에서 합칠 수 있다.
            const restored = held?.ownerId === userId && held.transfer === "replace" && cart.ownerId === userId && cart.transfer === "replace" ? held : null;
            if (held && !restored) clearHeldCart();
            // Claim the anonymous cart before network I/O. Failure binds it to this
            // account; signing out or switching accounts discards it, never re-merges it.
            if (cart.ownerId === null) {
                cart.setOwnership(userId, cart.items, cart.items.length ? "merge" : "none");
            } else if (cart.ownerId !== userId) {
                cart.setOwnership(userId, []);
                useWishlistStore.getState().clear();
                useStudioStore.getState().loadRecentsFromServer([]);
            }
            void (async () => {
                try {
                    const applyWishlist = useWishlistStore.getState().beginLoad();
                    const res = await fetch("/api/wishlist", options);
                    const json = await res.json() as ApiResponse<WishlistGetData>;
                    if (active() && res.ok && json.success && json.data) applyWishlist(json.data.productIds);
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
                // 조회하는 사이 직접 로그아웃해 비운 장바구니다. 회원이 상품을 지운 것으로 보고 저장하면 안 된다.
                if (current.ownerId !== userId) return;
                if (current.transfer === "merge") {
                    current.setOwnership(userId, mergeGuestCart(server, current.items), "replace");
                    await saveCart();
                } else if (current.transfer === "replace") {
                    if (restored) {
                        // 보존한 동안 다른 기기에서 담은 상품은 남긴다. 같은 상품은 보존한 수량을 쓴다(더하지 않는다).
                        // 되살린 뒤 회원이 지운 상품은 다시 넣지 않는다.
                        const own = new Set([...restored.items, ...beforeLoad, ...current.items].map(itemKey));
                        current.setOwnership(userId, [...current.items, ...server.filter((line) => !own.has(itemKey(line)))], "replace");
                        clearHeldCart();
                    }
                    await saveCart();
                } else {
                    if (current.items !== beforeLoad) {
                        // Preserve edits made while the initial GET was in flight.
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
                if (active()) {
                    ready = true;
                    setNotice(null);
                }
            } catch (error) {
                reportFailure(error);
            }
        })();

        return () => {
            controller.abort();
            if (timer) clearTimeout(timer);
            unsubscribe();
        };
    }, [status, userId, identity, retry]);

    if (!notice) return null;
    const text = sharedMessages[locale];
    return (
        <div role="status" className="fixed bottom-4 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border border-white/10 bg-zinc-900 px-4 py-3 text-sm text-zinc-200 shadow-2xl">
            <p className="flex-1">{text.signInEnded}{notice.cart ? ` ${text.signInEndedCart}` : ""}</p>
            <Link href={`/login?callbackUrl=${encodeURIComponent(pathname ?? "/")}`} className="font-bold text-brand-neon">{text.login}</Link>
            <button type="button" aria-label={text.dismiss} onClick={() => setNotice(null)} className="text-zinc-400 hover:text-white">×</button>
        </div>
    );
}
