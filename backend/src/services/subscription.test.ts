import { beforeEach, expect, it, vi } from 'vitest';
import type { AuthUser } from '../auth/keycloak.js';
import { changePlan, setCancellation } from './subscription.js';
import { testCard } from './mockPay.js';

const query = vi.fn();
vi.mock('../db/postgres.js', () => ({
  getShard: () => ({ transaction: (work: (client: { query: typeof query }) => Promise<void>) => work({ query }) }),
}));

const owner: AuthUser = {
  keycloakId: 'demo', email: 'anna.virtanen@example.com', fullName: 'Anna Virtanen',
  country: 'FI', roles: ['account_owner'], region: 'fi',
};
const standard = { version: 1, plan_id: 'standard', active: true };
beforeEach(() => { query.mockReset(); });

it('charges the database price and records the change in the same transaction', async () => {
  query.mockResolvedValueOnce({ rows: [standard] })
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rows: [{ price_cents: 1799 }] })
    .mockResolvedValueOnce({ rows: [{ provider_customer_id: 'mock_anna' }] });
  await changePlan(owner, 'anna', 'premium', 1);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO invoices'), ['anna', 'premium', 1799, 'paid']);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO subscription_events'),
    ['anna', 'plan_changed', 'standard', 'premium']);
});

it('does not make a second invoice when the other tab wins the update', async () => {
  query.mockResolvedValueOnce({ rows: [standard] }).mockResolvedValueOnce({ rowCount: 0 });
  await expect(changePlan(owner, 'anna', 'premium', 1)).rejects.toMatchObject({ status: 409 });
  expect(query).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining('AND version = $3'), ['anna', 'premium', 1]);
});

it('schedules cancellation without charging for another month', async () => {
  query.mockResolvedValueOnce({ rowCount: 1, rows: [standard] });
  await setCancellation(owner, 'anna', 1, true);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('cancel_at_period_end = $3'), ['anna', 1, true]);
  expect(query).toHaveBeenCalledTimes(2);
});

it('accepts only preset test cards', () => {
  expect(testCard({ brand: 'Visa', last4: '4242' }).brand).toBe('Visa');
  expect(() => testCard({ brand: 'Visa', last4: '1111' })).toThrow('test cards');
});
