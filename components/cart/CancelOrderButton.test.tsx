import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import { CancelOrderButton } from './CancelOrderButton';
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
beforeEach(() => refresh.mockClear());
afterEach(() => vi.unstubAllGlobals());
it('cancels once, refreshes the server status, and blocks repeated clicks', async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', fetchMock);
  render(<LanguageProvider initialLocale="en"><CancelOrderButton orderId="owned-order" /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel unpaid order' }));
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelled' })).toBeTruthy());
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith('/api/orders/owned-order/cancel', { method: 'POST' });
  expect(refresh).toHaveBeenCalledTimes(1);
});
it('keeps an error visible when the server rejects the state transition', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ success: false }) }));
  render(<LanguageProvider initialLocale="ko"><CancelOrderButton orderId="paid-order" /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: '미결제 주문 취소' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('취소하지 못했습니다'));
  expect(refresh).not.toHaveBeenCalled();
});
