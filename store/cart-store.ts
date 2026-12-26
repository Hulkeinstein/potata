import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CartItem, CartState } from '@/types';

export interface CartStore extends CartState {
    ownerId: string | null; // null is an anonymous cart, never an account cache
    transfer: "none" | "merge" | "replace";
    setOwnership: (ownerId: string | null, items: CartItem[], transfer?: "none" | "merge" | "replace") => void;
    isOpen: boolean;
    hasHydrated: boolean;
    toggleCart: () => void;
    openCart: () => void;
    closeCart: () => void;
    setHasHydrated: (v: boolean) => void;
    loadFromServer: (items: CartItem[]) => void;
}

const isSameCartItem = (left: CartItem, right: CartItem) =>
    left.product.id === right.product.id &&
    (left.size ?? "") === (right.size ?? "") &&
    (left.color ?? "") === (right.color ?? "");

export const useCartStore = create<CartStore>()(
    persist(
        (set, get) => ({
            items: [],
            ownerId: null,
            transfer: "none",
            setOwnership: (ownerId, items, transfer = "none") => set({ ownerId, items, transfer }),
            isOpen: false,
            hasHydrated: false,
            setHasHydrated: (v) => set({ hasHydrated: v }),
            addItem: (newItem) => set((state) => {
                const existingItem = state.items.find((item) => isSameCartItem(item, newItem));
                if (existingItem) {
                    return {
                        items: state.items.map((item) =>
                            isSameCartItem(item, newItem)
                                ? { ...item, quantity: item.quantity + newItem.quantity }
                                : item
                        ),
                        isOpen: true, // Open cart when adding item
                    };
                }
                return { items: [...state.items, newItem], isOpen: true };
            }),
            removeItem: (targetItem) => set((state) => ({
                items: state.items.filter((item) => !isSameCartItem(item, targetItem)),
            })),
            updateQuantity: (targetItem, delta) => set((state) => ({
                items: state.items.map((item) => {
                    if (isSameCartItem(item, targetItem)) {
                        const newQuantity = Math.max(1, item.quantity + delta);
                        return { ...item, quantity: newQuantity };
                    }
                    return item;
                }),
            })),
            toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),
            openCart: () => set({ isOpen: true }),
            closeCart: () => set({ isOpen: false }),
            clearCart: () => set({ items: [] }),
            // 로그인 시 서버 장바구니로 store를 덮어쓴다(서버가 진실의 원천)
            loadFromServer: (items) => set({ items }),
            totalItems: () => get().items.reduce((total, item) => total + item.quantity, 0),
            totalPrice: () => get().items.reduce((total, item) => total + item.product.price * item.quantity, 0),
        }),
        {
            name: 'cart-storage',
            version: 1,
            // Old caches have no owner; they may contain a previous account's cart.
            migrate: (): Pick<CartStore, "items" | "ownerId" | "transfer"> => ({ items: [], ownerId: null, transfer: 'none' }),
            partialize: ({ items, ownerId, transfer }) => ({ items, ownerId, transfer }),
            skipHydration: true, // Handle hydration manually if needed, or default behavior
            onRehydrateStorage: () => (state) => {
                state?.setHasHydrated(true);
            },
        }
    )
);

// 로그인이 끊겨 서버에 저장하지 못한 장바구니는 회원 id와 함께 따로 둔다. 화면이 읽는 items와 분리해
// 로그인하지 않은 동안 보이지 않게 하고, 다른 탭이 store를 통째로 다시 써도 남게 한다.
const HELD_CART_KEY = 'cart-held';
export type HeldCart = { ownerId: string; items: CartItem[]; transfer: "merge" | "replace" };

export function holdCart(held: HeldCart): void {
    try { localStorage.setItem(HELD_CART_KEY, JSON.stringify(held)); } catch { /* Storage unavailable. */ }
}

export function readHeldCart(): HeldCart | null {
    try {
        const held = JSON.parse(localStorage.getItem(HELD_CART_KEY) ?? "null") as Partial<HeldCart> | null;
        if (!held || typeof held.ownerId !== "string" || !Array.isArray(held.items) || (held.transfer !== "merge" && held.transfer !== "replace")) return null;
        return { ownerId: held.ownerId, items: held.items, transfer: held.transfer };
    } catch {
        return null;
    }
}

export function clearHeldCart(): void {
    try { localStorage.removeItem(HELD_CART_KEY); } catch { /* Storage unavailable. */ }
}

/** 직접 로그아웃하기 전에 부른다. 저장 값을 먼저 비워야 같은 브라우저의 다른 탭도 장바구니를 보존하지 않는다. */
export function clearCartForSignOut(): void {
    clearHeldCart();
    useCartStore.getState().setOwnership(null, []);
}
