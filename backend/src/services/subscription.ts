import type { AuthUser } from '../auth/keycloak.js';
import { getShard } from '../db/postgres.js';
import { HttpError } from '../errors.js';
import type { PaymentMethod, Plan, SubscriptionResponse } from '../types/api.js';
import { subscriptionSummary } from './accounts.js';
import { mockCharge, testCard } from './mockPay.js';

/** Read the account page from the owner's home shard. All plans are in euros. */
export async function getSubscription(user: AuthUser, accountId: string): Promise<SubscriptionResponse> {
  const db = getShard(user.region);
  const [subscription, plans, cards, invoices] = await Promise.all([
    subscriptionSummary(user, accountId),
    db.read<Plan>(
      `SELECT id, name, price_cents AS "priceCents", max_streams AS "maxStreams", video_quality AS quality
       FROM plans ORDER BY sort_order`),
    db.read<PaymentMethod>(
      'SELECT brand, last4 FROM payment_methods WHERE account_id = $1 AND is_default', [accountId]),
    db.read<SubscriptionResponse['invoices'][number]>(
      `SELECT i.id, i.issued_at AS "issuedAt", p.name AS plan, i.amount_cents AS "amountCents", i.status
       FROM invoices i JOIN plans p ON p.id = i.plan_id
       WHERE i.account_id = $1 ORDER BY i.issued_at DESC`, [accountId]),
  ]);
  return { subscription, plans, paymentMethod: cards[0] ?? null, invoices };
}

function conflict() {
  return new HttpError(409, 'SUBSCRIPTION_CHANGED', 'Your subscription was changed on another device.');
}

/** Start a new paid month. Version 0 means the account has never had a subscription. */
export async function changePlan(user: AuthUser, accountId: string, planId: string, version: number) {
  await getShard(user.region).transaction(async (client) => {
    const { rows: [old] } = await client.query<{ plan_id: string; version: number; active: boolean }>(
      `SELECT plan_id, version, status = 'active' AND current_period_end > now() AS active
       FROM subscriptions WHERE account_id = $1`, [accountId]);
    if ((old?.version ?? 0) !== version) throw conflict();
    if (old?.active && old.plan_id === planId) {
      throw new HttpError(400, 'SAME_PLAN', 'You already have this plan.');
    }

    // Two tabs may both read the same version. Only one can update it.
    const result = old
      ? await client.query(
        `UPDATE subscriptions SET plan_id = $2, version = version + 1, status = 'active',
           cancel_at_period_end = false, current_period_end = now() + interval '1 month', updated_at = now()
         WHERE account_id = $1 AND version = $3`, [accountId, planId, version])
      : await client.query(
        `INSERT INTO subscriptions (account_id, plan_id, current_period_end)
         VALUES ($1, $2, now() + interval '1 month') ON CONFLICT DO NOTHING`, [accountId, planId]);
    if (!result.rowCount) throw conflict();

    const { rows: [plan] } = await client.query('SELECT price_cents FROM plans WHERE id = $1', [planId]);
    const { rows: [card] } = await client.query(
      'SELECT provider_customer_id FROM payment_methods WHERE account_id = $1 AND is_default', [accountId]);
    const payment = mockCharge(card?.provider_customer_id, plan.price_cents);
    await client.query(
      `INSERT INTO invoices (account_id, plan_id, amount_cents, status, period_start, period_end)
       VALUES ($1, $2, $3, $4, current_date, (current_date + interval '1 month')::date - 1)`,
      [accountId, planId, payment.amountCents, payment.status]);
    await client.query(
      `INSERT INTO subscription_events (account_id, event_type, from_plan, to_plan)
       VALUES ($1, $2, $3, $4)`, [accountId, old ? 'plan_changed' : 'created', old?.plan_id, planId]);
  });
}

/** Stop or restore renewal without cutting off the paid period. */
export async function setCancellation(user: AuthUser, accountId: string, version: number, cancel: boolean) {
  await getShard(user.region).transaction(async (client) => {
    const result = await client.query(
      `UPDATE subscriptions SET cancel_at_period_end = $3, version = version + 1, updated_at = now()
       WHERE account_id = $1 AND version = $2 AND status IN ('active', 'past_due')
         AND current_period_end > now() AND cancel_at_period_end <> $3 RETURNING plan_id`,
      [accountId, version, cancel]);
    if (!result.rowCount) throw conflict();
    const plan = result.rows[0].plan_id;
    await client.query(
      `INSERT INTO subscription_events (account_id, event_type, from_plan, to_plan)
       VALUES ($1, $2, $3, $4)`, [accountId, cancel ? 'cancelled' : 'resumed', plan, cancel ? null : plan]);
  });
}

/** Store a test card for this account, replacing the default if one exists. */
export async function saveCard(user: AuthUser, accountId: string, input: PaymentMethod) {
  const card = testCard(input);
  await getShard(user.region).transaction(async (client) => {
    await client.query(
      `INSERT INTO payment_methods (account_id, provider_customer_id, brand, last4, exp_month, exp_year)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (account_id) WHERE is_default DO UPDATE SET
         brand = excluded.brand, last4 = excluded.last4, exp_month = excluded.exp_month, exp_year = excluded.exp_year`,
      [accountId, 'mock_' + accountId, card.brand, card.last4, card.expMonth, card.expYear]);
    await client.query(
      "INSERT INTO subscription_events (account_id, event_type) VALUES ($1, 'payment_method_changed')", [accountId]);
  });
}
