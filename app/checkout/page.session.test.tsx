import { webcrypto } from 'node:crypto';
import { Profiler } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import CheckoutClient from './CheckoutClient';

const push = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ id: '', status: 'unauthenticated' }));
const cart = vi.hoisted(() => ({ empty: false }));
const clearCart = vi.hoisted(() => vi.fn());
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: auth.id ? { user: { id: auth.id } } : null, status: auth.status }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back: vi.fn() }) }));
vi.mock('@/lib/reload-page', () => ({ reloadPage: vi.fn() }));
vi.mock('@/store/cart-store', () => {
  const items = [{ product: { id: '1', name: 'Jacket', brand: 'Potata', price: 100, imageUrl: '/jacket.png', category: 'Outer' }, quantity: 1 }];
  const store = { get items() { return cart.empty ? [] : items; }, clearCart, hasHydrated: true };
  return { useCartStore: Object.assign((selector?: (value: typeof store) => unknown) => selector ? selector(store) : store, { persist: { rehydrate: vi.fn() } }) };
});

const send = vi.fn();
const reply = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'application/json' } });
const NOTICE = '로그인 상태를 잠시 확인하지 못했습니다';
const login = () => fireEvent.click(screen.getByRole('button', { name: '로그인' }));
const page = (id: string, status = id ? 'authenticated' : 'unauthenticated') => {
  Object.assign(auth, { id, status });
  return <LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={true} /></LanguageProvider>;
};
const order = () => fireEvent.click(screen.getByRole('button', { name: '주문하기' }));
const fillAddress = () => {
  ['수령인', '전화번호', '건물·도로·지역'].forEach((name, index) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value: ['Test Buyer', '+971501234567', 'Test Building 12'][index] } }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Dubai' } });
};

beforeEach(() => {
  Object.assign(auth, { id: '', status: 'unauthenticated' });
  cart.empty = false;
  push.mockClear(); clearCart.mockClear(); send.mockReset();
  vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('fetch', send);
});
afterEach(() => vi.unstubAllGlobals());

describe('주문하기 — 로그인 화면으로 보내기 전 확인', () => {
  it('주문이 닫히면 비회원에게 주소나 로그인 요청 없이 안내한다', () => {
    render(<LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={false} /></LanguageProvider>);
    expect(screen.getByText(/현재 주문을 준비 중입니다/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull();
    expect(screen.queryByText(/결제 대기 상태|로그인/)).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('처음 조회 중에는 로그인을 숨기고 비회원에게 상품과 합계, 로그인만 보여 준다', () => {
    const view = render(page('', 'loading'));
    expect(screen.queryByText(/로그인/)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    view.rerender(page(''));
    expect(screen.getByText('Jacket')).toBeTruthy();
    expect(screen.getByText('AED 130')).toBeTruthy();
    expect(screen.getByText(/로그인.*배송/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(/주문하기|결제 대기 상태/)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('서버가 200과 null을 주면 로그인 화면으로 보낸다', async () => {
    send.mockResolvedValue(reply(200, 'null'));
    render(<LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    login(); login();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?callbackUrl=/checkout'));
    expect(send.mock.calls).toEqual([['/api/auth/session', { cache: 'no-store' }]]);
  });

  it.each([
    ['확인하지 못한 응답(503)', async () => reply(503, 'null')],
    ['연결 실패', async () => { throw new TypeError('Failed to fetch'); }],
    ['로그인 유지', async () => reply(200, '{"user":{"id":"A"}}')],
  ])('%s이면 보내지 않고 안내를 보이며 주문을 보내지 않는다', async (_label, answer) => {
    send.mockImplementation(answer);
    render(<LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    login(); login();
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
  });

  it('답을 기다리는 사이 화면을 떠났으면 보내지 않는다', async () => {
    let answer: (response: Response) => void = () => {};
    send.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
    const { unmount } = render(<LanguageProvider initialLocale="ko"><CheckoutClient ordersOpen={true} /></LanguageProvider>);
    login();
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    unmount();
    answer(reply(200, 'null'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(push).not.toHaveBeenCalled();
  });
});

describe('회원별 배송지', () => {
  it('같은 회원의 재조회 동안 입력과 초점을 유지하고 제출만 막는다', () => {
    const view = render(page('A'));
    fillAddress();
    const name = screen.getByDisplayValue('Test Buyer');
    name.focus();
    for (const id of ['A', '']) {
      view.rerender(page(id, 'loading'));
      expect(document.activeElement).toBe(name);
      expect(screen.getByDisplayValue('Test Buyer')).toBe(name);
      expect(screen.queryByText(/로그인/)).toBeNull();
      expect(screen.getByRole('button', { name: '주문하기' })).toHaveProperty('disabled', true);
      fireEvent.submit(name.closest('form')!);
    }
    view.rerender(page('A'));
    expect(screen.getByDisplayValue('Test Buyer')).toBe(name);
    expect(screen.getByRole('button', { name: '주문하기' })).toHaveProperty('disabled', false);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(['직접 전환', '현재 탭 로그아웃', '다른 탭 로그아웃', '재조회 중 다른 회원'])('%s 뒤 첫 화면부터 이전 주소를 버리고 재로그인해도 복원하지 않는다', (scenario) => {
    const frames: string[] = [];
    const renderPage = (id: string, status?: string) => (
      <Profiler id="checkout" onRender={() => {
        frames.push(...Array.from(document.querySelectorAll<HTMLInputElement>('input, select'), field => field.value));
      }}>{page(id, status)}</Profiler>
    );
    const view = render(renderPage('A'));
    fillAddress();
    expect(frames).toContain('Test Buyer');
    frames.length = 0;
    if (scenario === '현재 탭 로그아웃') {
      cart.empty = true;
      view.rerender(renderPage('A'));
    }
    if (scenario.endsWith('로그아웃')) {
      view.rerender(renderPage(''));
      expect(screen.queryByRole('textbox')).toBeNull();
      cart.empty = false;
      view.rerender(renderPage('A'));
    }
    if (scenario === '재조회 중 다른 회원') view.rerender(renderPage('B', 'loading'));
    view.rerender(renderPage('B'));
    expect(screen.getByRole('textbox', { name: '수령인' })).toHaveProperty('value', '');
    view.rerender(renderPage('A'));
    expect(screen.getByRole('textbox', { name: '수령인' })).toHaveProperty('value', '');
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(value => !value)).toBe(true);
  });

  it('주문 401이면 이동 전 배송지를 비운다', async () => {
    send.mockResolvedValueOnce(reply(401, '{}'));
    render(page('A')); fillAddress(); order();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login?callbackUrl=/checkout'));
    expect(screen.queryByDisplayValue('Test Buyer')).toBeNull();
    expect(screen.queryByDisplayValue('Test Building 12')).toBeNull();
    expect(clearCart).not.toHaveBeenCalled();
  });

  it('주문과 장바구니 비우기에 화면의 회원을 함께 보낸다', async () => {
    send.mockImplementation(async () => reply(200, '{"success":true}'));
    render(page('A')); fillAddress(); order();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map(([url, init]) => [url, JSON.parse(init.body).ownerId])).toEqual([['/api/orders', 'A'], ['/api/cart', 'A']]);
  });

  it.each([200, 400, 401])('이전 회원의 늦은 %s 응답이 새 회원에게 영향을 주지 않는다', async status => {
    let resolve!: (response: Response) => void;
    send.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    const view = render(page('A')); fillAddress(); order();
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    view.rerender(page('B'));
    const name = screen.getByRole('textbox', { name: '수령인' });
    fireEvent.change(name, { target: { value: 'Buyer B' } });
    await act(async () => resolve(reply(status, JSON.stringify({ success: status === 200 }))));
    expect(screen.getByDisplayValue('Buyer B')).toBe(name);
    expect(screen.getByRole('button', { name: '주문하기' })).toHaveProperty('disabled', false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(clearCart).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
  });
});
