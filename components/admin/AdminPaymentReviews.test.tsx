import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminPaymentReviews } from './AdminPaymentReviews';
import type { PaymentReviewDetail, PaymentReviewQueueItem } from '@/lib/payment-review-contract';
vi.mock('next-auth/react', () => ({ signIn: vi.fn() }));
const item: PaymentReviewQueueItem = { id: 'attempt-a', orderId: 'order-a', provider: 'qa_psp', externalPaymentId: 'intent-a', amountMinor: 13025, currency: 'AED', status: 'REQUIRES_REVIEW', reviewReason: 'LATE_OR_TERMINAL_SUCCESS', reviewStatus: 'OPEN', reviewRevision: 2, updatedAt: '2026-12-01T10:00:00.000Z', order: { status: 'CANCELLED', reservationStatus: 'RELEASED' }, lastEvent: null };
const detail: PaymentReviewDetail & { reauthMethod: 'PASSWORD' | 'GOOGLE' } = { attempt: item, events: { items: [], nextCursor: null }, history: { items: [], nextCursor: null }, reauthMethod: 'PASSWORD' };
const list = (items = [item]) => ({ items, total: items.length, page: 1, pageSize: 25, reauthMethod: 'PASSWORD' });
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => ({ success: true, data: value }) }) as Response;
const failure = (status: number) => ({ ok: false, status, json: async () => ({ success: false, error: 'private error details' }) }) as Response;
afterEach(() => vi.unstubAllGlobals());
async function select() { fireEvent.click(await screen.findByRole('button', { name: /order-a/ })); await screen.findByRole('textbox', { name: '대조 메모' }); }
function fill() { fireEvent.change(screen.getByRole('textbox', { name: '대조 메모' }), { target: { value: '결제사 원장 번호와 거래 금액을 대조했습니다.' } }); fireEvent.change(screen.getByLabelText('관리자 비밀번호'), { target: { value: 'temporary-password' } }); }

describe('admin payment reviews', () => {
  it('shows safe list errors, retries, empty states and applied filters', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(failure(500)).mockResolvedValue(ok(list([])));
    vi.stubGlobal('fetch', fetchMock); render(<AdminPaymentReviews />);
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('검토 목록을 불러오지 못했습니다'));
    expect(screen.queryByText('private error details')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 시도' }));
    expect(await screen.findByText('해당 조건의 결제 검토 대상이 없습니다.')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '검토 상태' }), { target: { value: 'REVIEWED' } });
    fireEvent.change(screen.getByRole('textbox', { name: '주문·결제 ID 검색' }), { target: { value: 'order-check' } });
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('status=REVIEWED') && String(url).includes('q=order-check'))).toBe(true));
  });

  it('keeps notes and the same retry key on stale writes while clearing password', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, options?: RequestInit) => options?.method === 'POST' ? failure(409) : ok(url.includes('?') ? list() : detail));
    vi.stubGlobal('fetch', fetchMock); render(<AdminPaymentReviews />); await select();
    expect(screen.getAllByText(/130.25/).length).toBeGreaterThan(0);
    fill(); fireEvent.click(screen.getByRole('button', { name: '대조 기록 저장' }));
    await screen.findByText(/다른 검토나 새 결제 이벤트가 반영됐습니다/);
    expect((screen.getByRole('textbox', { name: '대조 메모' }) as HTMLTextAreaElement).value).toContain('대조했습니다');
    expect((screen.getByLabelText('관리자 비밀번호') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('관리자 비밀번호'), { target: { value: 'temporary-password' } });
    fireEvent.click(screen.getByRole('button', { name: '대조 기록 저장' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(2));
    const bodies = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST').map(([, options]) => JSON.parse(options.body as string));
    expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);
    expect(bodies[0].expectedRevision).toBe(2);
    expect(bodies[0]).not.toHaveProperty('actorId');
  });

  it('refreshes an already selected case without losing its draft or getting stuck', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => ok(url.includes('?') ? list() : detail)));
    render(<AdminPaymentReviews />); await select(); fill();
    fireEvent.click(screen.getByRole('button', { name: /order-a/ }));
    await screen.findByRole('textbox', { name: '대조 메모' });
    expect((screen.getByRole('textbox', { name: '대조 메모' }) as HTMLTextAreaElement).value).toContain('대조했습니다');
    expect(screen.queryByText('상세를 불러오는 중입니다.')).toBeNull();
  });

  it('loads scoped event pages without discarding review notes', async () => {
    const event = { id: 'event-row', eventId: 'provider-event-2', externalPaymentId: 'intent-a', amountMinor: 13025, currency: 'AED', kind: 'SUCCEEDED', result: 'REVIEW', createdAt: '2026-12-01T10:00:00.000Z' };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => ok(url.includes('eventCursor=next-event') ? { ...detail, events: { items: [event], nextCursor: null } } : url.includes('?') ? list() : { ...detail, events: { items: [], nextCursor: 'next-event' } }));
    vi.stubGlobal('fetch', fetchMock); render(<AdminPaymentReviews />); await select(); fill();
    fireEvent.click(screen.getByRole('button', { name: '이벤트 더 보기' }));
    expect(await screen.findByText(/provider-event-2/)).toBeTruthy();
    expect((screen.getByRole('textbox', { name: '대조 메모' }) as HTMLTextAreaElement).value).toContain('대조했습니다');
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/admin/payment-reviews/attempt-a?eventCursor=next-event')).toBe(true);
  });

  it('ignores late detail responses from a previously selected payment', async () => {
    const other = { ...item, id: 'attempt-b', orderId: 'order-b' };
    let resolveOld!: (response: Response) => void;
    const old = new Promise<Response>(resolve => { resolveOld = resolve; });
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => url.includes('?') ? Promise.resolve(ok(list([item, other]))) : url.endsWith('attempt-a') ? old : Promise.resolve(ok({ ...detail, attempt: other }))));
    render(<AdminPaymentReviews />);
    fireEvent.click(await screen.findByRole('button', { name: /order-a/ }));
    fireEvent.click(screen.getByRole('button', { name: /order-b/ }));
    const region = screen.getByRole('region', { name: '결제 검토 상세' });
    await within(region).findByText('attempt-b');
    resolveOld(ok(detail));
    await waitFor(() => expect(within(region).queryByText('attempt-a')).toBeNull());
  });

  it('records without any monetary action and refreshes the detail after success', async () => {
    let saved = false;
    const fetchMock = vi.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') { saved = true; return ok({ id: 'audit-1' }); }
      return ok(url.includes('?') ? list() : { ...detail, attempt: { ...item, reviewRevision: saved ? 3 : 2 } });
    });
    vi.stubGlobal('fetch', fetchMock); render(<AdminPaymentReviews />); await select(); fill();
    fireEvent.click(screen.getByRole('button', { name: '대조 기록 저장' }));
    expect(await screen.findByText('대조 기록을 저장했습니다. 결제·주문·재고 상태는 변경하지 않았습니다.')).toBeTruthy();
    await screen.findByRole('textbox', { name: '대조 메모' });
    expect((screen.getByRole('textbox', { name: '대조 메모' }) as HTMLTextAreaElement).value).toBe('');
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
    expect(fetchMock.mock.calls.every(([url]) => String(url).startsWith('/api/admin/payment-reviews'))).toBe(true);
  });
});
