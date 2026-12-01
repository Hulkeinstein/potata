import { normalizeOrderInput } from '@/lib/order-contract';
import type { CreateOrderRequest } from '@/types';

const STORAGE_KEY = 'potata:checkout-attempts:v1';

// Retain only request digests and random keys in this tab. Never persist an address.
// Keep past attempts too: A→B→A must reuse A after an ambiguous network response.
export async function getCheckoutAttemptKey(request: Omit<CreateOrderRequest, 'idempotencyKey'>, userId: string): Promise<string> {
  if (!userId) throw new Error('Authenticated account required');
  const normalized = normalizeOrderInput({ ...request, idempotencyKey: 'checkout_hash_placeholder' });
  const canonical = { userId, items: normalized.items, shippingAddress: normalized.shippingAddress };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical)));
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const raw = sessionStorage.getItem(STORAGE_KEY);
  const attempts: Record<string, string> = raw ? JSON.parse(raw) : {};
  if (!attempts || typeof attempts !== 'object' || Array.isArray(attempts)) throw new Error('Invalid checkout retry state');
  const saved = attempts[fingerprint];
  if (typeof saved === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(saved)) return saved;
  // Fail closed rather than silently forget an unresolved attempt when storage is full.
  if (Object.keys(attempts).length >= 100) throw new Error('Checkout retry storage is full');
  const key = crypto.randomUUID();
  attempts[fingerprint] = key;
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attempts));
  return key;
}

export function completeCheckoutAttempt(key: string): void {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const attempts = raw ? JSON.parse(raw) : {};
    for (const [digest, value] of Object.entries(attempts)) if (value === key) delete attempts[digest];
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attempts));
  } catch { /* A confirmed order must still finish when storage becomes unavailable. */ }
}
