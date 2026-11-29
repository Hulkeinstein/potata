import type { CartItem } from "@/types";

const key = (item: CartItem) => JSON.stringify([item.product.id, item.size ?? "", item.color ?? ""]);

/** Server snapshots win for matching lines; the cart API validates all quantities and products. */
export function mergeGuestCart(server: CartItem[], guest: CartItem[]): CartItem[] {
    const merged = new Map(server.map((item) => [key(item), { ...item }]));
    for (const item of guest) {
        const existing = merged.get(key(item));
        merged.set(key(item), existing ? { ...existing, quantity: existing.quantity + item.quantity } : { ...item });
    }
    return [...merged.values()];
}
