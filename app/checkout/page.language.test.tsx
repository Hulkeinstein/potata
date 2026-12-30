import { webcrypto } from 'node:crypto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import CheckoutClient from './CheckoutClient';

const cart = vi.hoisted(() => ({ items: [] as import('@/types').CartItem[], clearCart: vi.fn() }));

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'buyer-1' } }, status: 'authenticated' }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
vi.mock('@/store/cart-store', () => {
  const store = { get items() { return cart.items; }, clearCart: cart.clearCart, hasHydrated: true };
  return { useCartStore: Object.assign((selector?: (value: typeof store) => unknown) => selector ? selector(store) : store, { persist: { rehydrate: vi.fn() } }) };
});

describe('checkout language', () => {
  beforeEach(() => { cart.items = []; cart.clearCart.mockClear(); sessionStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it.each([['en', 375], ['ko', 375], ['en', 1280], ['ko', 1280]] as const)('%s에서 너비 %i로 필수 입력과 전화번호 예시를 안내한다', (locale, width) => {
    vi.stubGlobal('innerWidth', width);
    cart.items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 } as import('@/types').CartItem];
    render(<LanguageProvider initialLocale={locale}><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    expect(screen.getByText(/0501234567.*\+971501234567/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Place order' : '주문하기' }));
    const name = screen.getByRole('textbox', { name: locale === 'en' ? 'Recipient name' : '수령인' });
    expect(document.getElementById(name.getAttribute('aria-describedby')!)?.textContent).toMatch(locale === 'en' ? /required/i : /입력/);
  });
  it.each([[499, 'AED 529', 'AED 30'], [500, 'AED 500', 'Free'], [501, 'AED 501', 'Free']])(
    'calculates shipping at subtotal %s', (price, total, shipping) => {
      cart.items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 } as import('@/types').CartItem];
      render(<LanguageProvider initialLocale="en"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
      expect(screen.getAllByText(total).length).toBeGreaterThan(0);
      expect(screen.getByText(shipping)).toBeTruthy();
    },
  );
  it.each(['en', 'ko'] as const)('keeps the cart and explains disabled ordering in %s', async (locale) => {
    cart.items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 } as import('@/types').CartItem];
    const fetchMock = vi.fn().mockResolvedValue({ status: 503, ok: false, json: async () => ({ success: false, code: 'COMMERCE_UNAVAILABLE' }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<LanguageProvider initialLocale={locale}><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    fireEvent.change(screen.getByRole('textbox', { name: locale === 'en' ? 'Recipient name' : '수령인' }), { target: { value: 'Test Buyer' } });
    fireEvent.change(screen.getByRole('textbox', { name: locale === 'en' ? 'Phone number' : '전화번호' }), { target: { value: '+971501234567' } });
    fireEvent.change(screen.getByRole('textbox', { name: locale === 'en' ? 'Building, street and area' : '건물·도로·지역' }), { target: { value: 'Test Building 12' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Dubai' } });
    fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Place order' : '주문하기' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(locale === 'en' ? 'Your shopping bag has been kept.' : '장바구니 상품은 그대로 보관됩니다.'));
    expect(screen.queryByText(/No payment is taken yet|결제 대기 상태/)).toBeNull();
    expect(cart.clearCart).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cart.items).toHaveLength(1);
  });
  it('shows the Korean fee and inclusive free shipping hint', () => {
    cart.items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 } as import('@/types').CartItem];
    render(<LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    expect(screen.getByText('배송비 AED 30. AED 500 이상 구매 시 무료 배송')).toBeTruthy();
    expect(screen.getByText('AED 130')).toBeTruthy();
  });
  it('주문이 닫히면 빈 장바구니보다 닫힘 안내를 먼저 보여 준다', () => {
    render(<LanguageProvider initialLocale="en"><CheckoutClient ordersOpen={false} /></LanguageProvider>);
    expect(screen.getByText(/Ordering is not available yet/)).toBeTruthy();
    expect(screen.queryByText('Your bag is empty.')).toBeNull();
  });
  it('shows the empty order in English without submitting an order', () => {
    render(<LanguageProvider initialLocale="en"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    expect(screen.getByRole('heading', { name: 'Review order' })).toBeTruthy();
    expect(screen.getByText('Your bag is empty.')).toBeTruthy();
  });
  it('shows the empty order in Korean without submitting an order', () => {
    render(<LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    expect(screen.getByRole('heading', { name: '주문 확인' })).toBeTruthy();
    expect(screen.getByText('장바구니가 비어 있습니다')).toBeTruthy();
  });
});
