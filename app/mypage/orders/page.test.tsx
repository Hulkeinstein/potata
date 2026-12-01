import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), findMany: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { order: { findMany: mocks.findMany } } }));
vi.mock('@/components/cart/CommerceText', () => ({ CommerceText: ({ name }: { name: string }) => name, OrderDate: ({ date }: { date: string }) => date, OrderStatusText: ({ status }: { status: string }) => status, PaymentStatusText: ({ status }: { status: string }) => status }));
vi.mock('@/components/cart/CancelOrderButton', () => ({ CancelOrderButton: () => <button>cancel-reservation</button> }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
import OrdersPage from './page';
import { legacyOrderSelect } from '@/lib/commerce-schema';
const legacy = { id: 'legacy-order', userId: 'buyer-1', items: [{ productId: 'p1', brand: 'QA', name: 'Legacy Jacket', price: 100, quantity: 1 }], subtotal: 100, shipping: 30, total: 130, status: 'PENDING', idempotencyKey: null, createdAt: new Date('2026-11-01'), updatedAt: new Date('2026-11-01') };
beforeEach(() => { vi.resetAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'buyer-1' } }); });
afterEach(() => vi.unstubAllEnvs());
it('renders existing orders without querying new columns or relations before migration', async () => {
  vi.stubEnv('COMMERCE_SCHEMA_READY', undefined);
  mocks.findMany.mockImplementation(async (query) => { expect(query.select).toEqual(legacyOrderSelect); expect(query.include).toBeUndefined(); return [legacy]; });
  render(await OrdersPage());
  expect(screen.getByText('Legacy Jacket')).toBeTruthy(); expect(screen.getByText('AED 130')).toBeTruthy(); expect(screen.queryByText('cancel-reservation')).toBeNull();
});
it('shows the address and reserved-order actions only after schema readiness', async () => {
  vi.stubEnv('COMMERCE_SCHEMA_READY', 'true');
  mocks.findMany.mockResolvedValue([{ ...legacy, shippingAddress: { recipientName: 'QA Buyer', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'QA Building' }, reservationStatus: 'ACTIVE', reservationExpiresAt: new Date('2026-12-01'), paymentAttempt: { status: 'PENDING' } }]);
  render(await OrdersPage());
  expect(screen.getByText('QA Building')).toBeTruthy(); expect(screen.getByText('cancel-reservation')).toBeTruthy();
});
