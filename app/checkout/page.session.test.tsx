import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import CheckoutPage from './page';

const push = vi.hoisted(() => vi.fn());
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back: vi.fn() }) }));
vi.mock('@/lib/reload-page', () => ({ reloadPage: vi.fn() }));
vi.mock('@/store/cart-store', () => {
  const store = { items: [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 }], clearCart: vi.fn(), hasHydrated: true };
  return { useCartStore: Object.assign((selector?: (value: typeof store) => unknown) => selector ? selector(store) : store, { persist: { rehydrate: vi.fn() } }) };
});

const send = vi.fn();
const reply = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'application/json' } });
const NOTICE = '로그인 상태를 잠시 확인하지 못했습니다';
const order = () => fireEvent.click(screen.getByRole('button', { name: '주문하기' }));
const fillAddress = () => {
  ['수령인', '전화번호', '건물·도로·지역'].forEach((name, index) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value: ['Test Buyer', '+971501234567', 'Test Building 12'][index] } }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Dubai' } });
};

beforeEach(() => { push.mockClear(); send.mockReset(); vi.stubGlobal('fetch', send); });
afterEach(() => vi.unstubAllGlobals());

describe('주문하기 — 로그인 화면으로 보내기 전 확인', () => {
  it('서버가 200과 null을 주면 로그인 화면으로 보낸다', async () => {
    send.mockResolvedValue(reply(200, 'null'));
    render(<LanguageProvider initialLocale="ko"><CheckoutPage /></LanguageProvider>);
    fillAddress(); order();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?callbackUrl=/checkout'));
    expect(send.mock.calls).toEqual([['/api/auth/session', { cache: 'no-store' }]]);
  });

  it.each([
    ['확인하지 못한 응답(503)', async () => reply(503, 'null')],
    ['연결 실패', async () => { throw new TypeError('Failed to fetch'); }],
  ])('%s이면 보내지 않고 안내를 보이며 주문을 보내지 않는다', async (_label, answer) => {
    send.mockImplementation(answer);
    render(<LanguageProvider initialLocale="ko"><CheckoutPage /></LanguageProvider>);
    fillAddress(); order(); order();
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
  });

  it('답을 기다리는 사이 화면을 떠났으면 보내지 않는다', async () => {
    let answer: (response: Response) => void = () => {};
    send.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
    const { unmount } = render(<LanguageProvider initialLocale="ko"><CheckoutPage /></LanguageProvider>);
    fillAddress(); order();
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    unmount();
    answer(reply(200, 'null'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(push).not.toHaveBeenCalled();
  });
});
