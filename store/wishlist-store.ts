import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ApiResponse, WishlistToggleData } from '@/types';

type PendingToggle = { confirmed: boolean; changed: boolean };

interface WishlistState {
    items: string[];
    hasHydrated: boolean;
    toggle: (id: string) => Promise<void>;
    clear: () => void;
    beginLoad: () => (ids: string[]) => void;
    setHasHydrated: (hasHydrated: boolean) => void;
}

export const useWishlistStore = create<WishlistState>()(
    persist(
        (set, get) => {
            const pending = new Map<string, PendingToggle>();
            let savedDuringLoad: Set<string> | undefined;

            function showLiked(id: string, liked: boolean) {
                const { items } = get();
                if (items.includes(id) !== liked) {
                    set({ items: liked ? [...items, id] : items.filter(item => item !== id) });
                }
            }

            return {
                items: [],
                hasHydrated: false,
                setHasHydrated: (hasHydrated) => set({ hasHydrated }),
                clear: () => {
                    pending.clear();
                    savedDuringLoad = undefined;
                    set({ items: [] });
                },
                beginLoad: () => {
                    // 조회마다 다른 집합을 써서 비우거나 다시 조회한 뒤의 옛 응답도 거른다.
                    const saved = new Set<string>();
                    savedDuringLoad = saved;
                    return (ids) => {
                        if (savedDuringLoad !== saved) return;
                        savedDuringLoad = undefined;
                        const next = new Set(ids);
                        for (const [id, request] of pending) {
                            if (!saved.has(id)) request.confirmed = next.has(id);
                        }
                        const visible = new Set(get().items);
                        for (const id of new Set([...saved, ...pending.keys()])) {
                            if (visible.has(id)) next.add(id);
                            else next.delete(id);
                        }
                        set({ items: [...next] });
                    };
                },
                toggle: async (productId) => {
                    const liked = get().items.includes(productId);
                    const current = pending.get(productId);
                    if (current) {
                        current.changed = true;
                        showLiked(productId, !liked);
                        return;
                    }

                    const request = { confirmed: liked, changed: false };
                    pending.set(productId, request);
                    showLiked(productId, !liked);
                    try {
                        do {
                            request.changed = false;
                            const res = await fetch('/api/wishlist', {
                                method: 'POST',
                                headers: { 'content-type': 'application/json' },
                                body: JSON.stringify({ productId }),
                            });
                            if (!res.ok) throw new Error('Wishlist save failed');
                            const result: ApiResponse<WishlistToggleData> = await res.json();
                            if (pending.get(productId) !== request) return;
                            if (!result.success || typeof result.data?.liked !== 'boolean') throw new Error('Invalid wishlist response');
                            request.confirmed = result.data.liked;
                            savedDuringLoad?.add(productId);
                            // 추가 클릭이 없으면 다른 탭의 변경까지 반영한 서버 응답을 따른다.
                        } while (request.changed && get().items.includes(productId) !== request.confirmed);
                    } catch {
                        if (pending.get(productId) === request) console.warn('[Wishlist] 찜 저장 실패');
                    } finally {
                        if (pending.get(productId) === request) {
                            pending.delete(productId);
                            showLiked(productId, request.confirmed);
                        }
                    }
                },
            };
        },
        {
            name: 'wishlist-storage',
            partialize: ({ items }) => ({ items }),
            onRehydrateStorage: () => (state) => {
                state?.setHasHydrated(true);
            },
        }
    )
);
