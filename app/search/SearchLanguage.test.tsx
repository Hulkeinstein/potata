import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SearchContent } from './SearchContent';
const language = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/components/providers/LanguageProvider', () => ({ useLanguage: () => language }));
vi.mock('@/components/ui/ProductCard', () => ({
  ProductCard: ({ product }: { product: { name: string } }) => <article>{product.name}</article>,
}));
beforeEach(() => { language.locale = 'en'; });

it('translates search feedback without translating the user query', () => {
  // Given
  const view = render(<SearchContent query="Original Query" products={[]} />);
  expect(screen.getByText(/No results for/)).toBeTruthy();
  // When
  language.locale = 'ko';
  view.rerender(<SearchContent query="Original Query" products={[]} />);
  // Then
  expect(screen.getByText('검색 결과가 없습니다: "Original Query"')).toBeTruthy();
});

it.each([
  ['en', ['All Products', 'CATEGORY', 'BRANDS']],
  ['ko', ['전체 상품', '카테고리', '브랜드']],
] as const)('%s 검색 결과가 없으면 세 링크로 상품을 탐색할 수 있다', (locale, labels) => {
  language.locale = locale;
  const { container } = render(<SearchContent query="Original Query" products={[]} />);
  const destinations: string[] = [];
  container.addEventListener('click', event => {
    if (!event.defaultPrevented && event.target instanceof HTMLAnchorElement) {
      destinations.push(event.target.pathname);
      event.preventDefault();
    }
  });
  expect(screen.getAllByRole('link')).toHaveLength(3);
  labels.forEach(name => fireEvent.click(screen.getByRole('link', { name })));
  expect(destinations).toEqual(['/shop', '/category', '/brands']);
});

it('입력 전에는 안내를, 검색 결과가 있으면 상품 목록을 보여 준다', () => {
  const view = render(<SearchContent query="" products={[]} />);
  expect(screen.getByText('Enter a search term.')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();

  const product = { id: '1', brand: 'Test', name: 'Blue Hoodie', price: 100, imageUrl: '/hoodie.jpg' };
  view.rerender(<SearchContent query="hoodie" products={[product]} />);
  expect(screen.getByText('"hoodie" — 1 results')).toBeTruthy();
  expect(screen.getByRole('article').textContent).toBe(product.name);
  expect(screen.queryByRole('link')).toBeNull();
});
