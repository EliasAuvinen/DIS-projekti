/**
 * Account lookup and first-login provisioning.
 *
 * Keycloak owns credentials; PostgreSQL owns the account. The first time a newly registered user
 * calls the API, an account row and a first profile are created on the shard of their home region.
 * Seeded demo users already have accounts (linked by their fixed Keycloak id).
 */
import type { AuthUser } from '../auth/keycloak.js';
import { getShard } from '../db/postgres.js';
import type { SubscriptionSummaryDto } from '../types/api.js';

export interface AccountRow extends Record<string, unknown> {
  id: string;
  email: string;
  full_name: string;
  country: string;
  region: string;
  /** GDPR consent: may watch history be stored? (Progress for "Resume" is always kept.) */
  consent_watch_history: boolean;
}

/**
 * Finds the user's account on their regional shard, creating it (plus a first profile) if missing.
 * Safe under concurrent first logins: the insert uses ON CONFLICT and the row is read back.
 * @param user - the signed-in user from the token
 * @returns the account row and whether it was created by this call
 */
export async function findOrProvisionAccount(user: AuthUser): Promise<{ account: AccountRow; createdNow: boolean }> {
  const shard = getShard(user.region);

  const existing = await shard.read<AccountRow>(
    'SELECT id, email, full_name, country, region, consent_watch_history FROM accounts WHERE keycloak_user_id = $1',
    [user.keycloakId],
  );
  if (existing[0]) return { account: existing[0], createdNow: false };

  return shard.transaction(async (client) => {
    // An account created earlier with the same email (e.g. seeded) is linked instead of duplicated.
    const linked = await client.query<AccountRow>(
      `UPDATE accounts SET keycloak_user_id = $1
        WHERE lower(email) = lower($2) AND keycloak_user_id IS NULL
        RETURNING id, email, full_name, country, region, consent_watch_history`,
      [user.keycloakId, user.email],
    );
    if (linked.rows[0]) return { account: linked.rows[0], createdNow: false };

    const inserted = await client.query<AccountRow>(
      `INSERT INTO accounts (keycloak_user_id, email, full_name, country, region)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING
       RETURNING id, email, full_name, country, region, consent_watch_history`,
      [user.keycloakId, user.email, user.fullName, user.country, user.region],
    );
    if (!inserted.rows[0]) {
      // Another request created it at the same moment.
      const again = await client.query<AccountRow>(
        'SELECT id, email, full_name, country, region, consent_watch_history FROM accounts WHERE keycloak_user_id = $1',
        [user.keycloakId],
      );
      return { account: again.rows[0]!, createdNow: false };
    }

    const account = inserted.rows[0];
    const firstName = user.fullName.split(' ')[0] || 'Me';
    await client.query(
      'INSERT INTO profiles (account_id, name, display_language) VALUES ($1, $2, $3)',
      [account.id, firstName.slice(0, 40), user.country === 'SE' ? 'sv' : 'fi'],
    );
    return { account, createdNow: true };
  });
}

/**
 * Reads the account's subscription summary.
 * @param user - signed-in user (decides the shard)
 * @param accountId - account id
 * @returns the summary, or null if the account has no subscription yet
 */
export async function subscriptionSummary(user: AuthUser, accountId: string): Promise<SubscriptionSummaryDto | null> {
  const rows = await getShard(user.region).read<{
    version: number; plan_id: string; plan_name: string; status: SubscriptionSummaryDto['status']; current_period_end: Date; cancel_at_period_end: boolean;
  }>(
    `SELECT s.version, s.plan_id, p.name AS plan_name, s.status, s.current_period_end, s.cancel_at_period_end
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.account_id = $1`,
    [accountId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    version: row.version,
    planId: row.plan_id,
    planName: row.plan_name,
    status: row.status,
    currentPeriodEnd: row.current_period_end.toISOString(),
    cancelAtPeriodEnd: row.cancel_at_period_end,
  };
}
