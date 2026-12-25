import { webcrypto } from 'node:crypto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import type { Locale } from '@/lib/i18n/locale';
import CheckoutPage from './page';

const cart = vi.hoisted(() => ({ items: [] as import('@/types').CartItem[], clearCart: vi.fn() }));
const push = vi.hoisted(() => vi.fn());
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'buyer-1' } }, status: 'authenticated' }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back: vi.fn() }) }));
vi.mock('@/store/cart-store', () => {
  const store = { get items() { return cart.items; }, clearCart: cart.clearCart, hasHydrated: true };
  return { useCartStore: Object.assign((selector?: (value: typeof store) => unknown) => selector ? selector(store) : store, { persist: { rehydrate: vi.fn() } }) };
});

const item = (id: string, quantity: number) => ({ product: { id, name: `Jacket ${id}`, brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity }) as import('@/types').CartItem;
const send = vi.fn();
const reply = (status: number, body: unknown) => ({ status, ok: status < 400, json: async () => body });
const show = (locale: Locale) => render(<LanguageProvider initialLocale={locale}><CheckoutPage /></LanguageProvider>);
const submit = (locale: Locale) => screen.getByRole('button', { name: locale === 'en' ? 'Place order' : '주문하기' });
const fillAddress = (locale: Locale) => {
  const names = locale === 'en' ? ['Recipient name', 'Phone number', 'Building, street and area'] : ['수령인', '전화번호', '건물·도로·지역'];
  ['Test Buyer', '+971501234567', 'Test Building 12'].forEach((value, index) => fireEvent.change(screen.getByRole('textbox', { name: names[index] }), { target: { value } }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Dubai' } });
};
const sentKey = (call: number) => JSON.parse(send.mock.calls[call][1].body).idempotencyKey as string;

beforeEach(() => {
  cart.items = [item('1', 1)]; cart.clearCart.mockClear(); push.mockClear(); send.mockReset(); sessionStorage.clear();
  vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('fetch', send);
});
afterEach(() => vi.unstubAllGlobals());

describe('주문 정책 안내', () => {
  it.each([
    ['ORDER_QUANTITY_LIMIT', 400, /up to 5 of each option and 10 items/, /한 옵션은 5개, 한 번에 모두 10개/],
    ['OPEN_ORDER_LIMIT', 409, /Cancel an unpaid order/, /결제하지 않은 주문을 취소하면/],
    ['ORDER_TOO_FREQUENT', 429, /Too many order requests/, /주문 요청이 너무 잦습니다/],
    ['ORDER_DAILY_LIMIT', 429, /4 AM Dubai time/, /한국 시간 오전 9시/],
    ['ORDER_CLOSED', 409, /cancelled or expired/, /취소되었거나 만료되었습니다/],
  ] as const)('%s를 한국어와 영어로 알리고 장바구니와 주소를 유지한다', async (code, status, en, ko) => {
    for (const [locale, message] of [['en', en], ['ko', ko]] as const) {
      send.mockResolvedValueOnce(reply(status, { success: false, code, orderIds: ['o1'] }));
      const view = show(locale);
      fillAddress(locale);
      fireEvent.click(submit(locale));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(message));
      expect(screen.getByDisplayValue('Test Building 12')).toBeTruthy();
      expect(submit(locale)).toHaveProperty('disabled', false);
      view.unmount();
    }
    expect(cart.clearCart).not.toHaveBeenCalled(); expect(push).not.toHaveBeenCalled();
  });

  it('대기 주문이 막으면 그 주문으로 가는 링크를 준다', async () => {
    send.mockResolvedValueOnce(reply(409, { success: false, code: 'OPEN_ORDER_LIMIT', orderIds: ['o1', 'o2'] }));
    show('ko'); fillAddress('ko'); fireEvent.click(submit('ko'));
    expect((await screen.findByRole('link', { name: '결제하지 않은 주문 보기' })).getAttribute('href')).toBe('/mypage/orders#order-o1');
  });

  it.each([['ORDER_CLOSED', false], ['OPEN_ORDER_LIMIT', true], ['ORDER_QUANTITY_LIMIT', true], ['ORDER_TOO_FREQUENT', true], ['ORDER_DAILY_LIMIT', true]])('%s 뒤에 다시 보내면 같은 key인지: %s', async (code, same) => {
    send.mockResolvedValueOnce(reply(409, { success: false, code })).mockResolvedValueOnce(reply(200, { success: true, data: { id: 'new' } })).mockResolvedValue(reply(200, { success: true }));
    show('ko'); fillAddress('ko'); fireEvent.click(submit('ko'));
    await screen.findByRole('alert');
    fireEvent.click(submit('ko'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/mypage/orders'));
    expect(sentKey(0) === sentKey(1)).toBe(same);
    expect(cart.clearCart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['합계 11개', [item('1', 5), item('2', 5), item('3', 1)]],
    ['한 옵션 6개', [item('1', 6)]],
  ])('%s면 이유를 보여 주고 보내지 않는다', (_name, items) => {
    cart.items = items;
    show('ko'); fillAddress('ko');
    expect(screen.getByRole('alert').textContent).toMatch(/한 옵션은 5개/);
    expect(submit('ko')).toHaveProperty('disabled', true);
    fireEvent.submit(submit('ko').closest('form')!);
    // 보내기 시작하면 버튼 문구가 바로 바뀐다.
    expect(submit('ko')).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it('합계 10개는 보낼 수 있다', () => {
    cart.items = [item('1', 5), item('2', 5)];
    show('ko');
    expect(screen.queryByRole('alert')).toBeNull(); expect(submit('ko')).toHaveProperty('disabled', false);
  });
});
