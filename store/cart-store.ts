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
