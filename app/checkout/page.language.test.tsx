import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import CheckoutPage from './page';

const cart = vi.hoisted(() => ({ items: [] as import('@/types').CartItem[] }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
vi.mock('@/store/cart-store', () => {
  const store = { get items() { return cart.items; }, clearCart: vi.fn(), hasHydrated: true };
  return { useCartStore: Object.assign((selector?: (value: typeof store) => unknown) => selector ? selector(store) : store, { persist: { rehydrate: vi.fn() } }) };
});

describe('checkout language', () => {
  beforeEach(() => { cart.items = []; });
  it.each([[499, 'AED 529', 'AED 30'], [500, 'AED 500', 'Free'], [501, 'AED 501', 'Free']])(
    'calculates shipping at subtotal %s', (price, total, shipping) => {
      cart.items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 } as import('@/types').CartItem];
      render(<LanguageProvider initialLocale="en"><CheckoutPage /></LanguageProvider>);
      expect(screen.getAllByText(total).length).toBeGreaterThan(0);
      expect(screen.getByText(shipping)).toBeTruthy();
    },
  );
  it('shows the Korean fee and inclusive free shipping hint', () => {
    cart.items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 } as import('@/types').CartItem];
    render(<LanguageProvider initialLocale="ko"><CheckoutPage /></LanguageProvider>);
    expect(screen.getByText('배송비 AED 30. AED 500 이상 구매 시 무료 배송')).toBeTruthy();
    expect(screen.getByText('AED 130')).toBeTruthy();
  });
  it('shows the empty order in English without submitting an order', () => {
    render(<LanguageProvider initialLocale="en"><CheckoutPage /></LanguageProvider>);
    expect(screen.getByRole('heading', { name: 'Review order' })).toBeTruthy();
    expect(screen.getByText('Your bag is empty.')).toBeTruthy();
  });
  it('shows the empty order in Korean without submitting an order', () => {
    render(<LanguageProvider initialLocale="ko"><CheckoutPage /></LanguageProvider>);
    expect(screen.getByRole('heading', { name: '주문 확인' })).toBeTruthy();
    expect(screen.getByText('장바구니가 비어 있습니다')).toBeTruthy();
  });
});
