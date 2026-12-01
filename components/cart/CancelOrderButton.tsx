'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getCommerceMessages } from '@/lib/i18n/commerce-messages';

export function CancelOrderButton({ orderId }: { readonly orderId: string }) {
  const text = getCommerceMessages(useLanguage().locale);
  const router = useRouter();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  async function cancel() {
    if (lock.current || cancelled) return;
    lock.current = true;
    setPending(true);
    setError(false);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error('Cancellation failed');
      setCancelled(true);
      router.refresh();
    } catch { setError(true); }
    finally { lock.current = false; setPending(false); }
  }
  return <div>
    <button type="button" onClick={() => void cancel()} disabled={pending || cancelled} className="text-sm border border-white/20 rounded-lg px-4 py-2 disabled:opacity-40">{cancelled ? text.cancelled : pending ? text.cancelling : text.cancelOrder}</button>
    {error && <p role="alert" className="text-sm text-red-400 mt-2">{text.cancelError}</p>}
  </div>;
}
