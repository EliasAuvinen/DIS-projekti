/**
 * GET /api/me — who am I? (Login, Fig 1)
 * Databases: PostgreSQL (account, profiles, subscription on the user's regional shard).
 * On the first call after registration the account is provisioned on the right shard.
 */
import { Router } from 'express';
import { currentUser } from '../auth/middleware.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { findOrProvisionAccount, subscriptionSummary } from '../services/accounts.js';
import { listProfiles } from '../services/profiles.js';
import type { MeResponse } from '../types/api.js';

export const meRouter = Router();

meRouter.get('/me', async (req, res) => {
  const user = currentUser(req);
  // Staff (content managers, support agents) are not customers and get no account row.
  if (!user.roles.includes('account_owner')) {
    throw new HttpError(403, 'NOT_A_CUSTOMER', 'This user has no customer account');
  }
  const { account, createdNow } = await findOrProvisionAccount(user);
  const [profiles, subscription] = await Promise.all([
    listProfiles(user, account.id),
    subscriptionSummary(user, account.id),
  ]);

  const body: MeResponse = {
    account: {
      id: account.id,
      email: account.email,
      fullName: account.full_name,
      homeCountry: user.country,
      region: user.region,
      createdNow,
    },
    roles: user.roles,
    catalogueCountry: req.country ?? user.country,
    profiles,
    subscription,
    demoFeatures: config.DEMO_FEATURES,
  };
  res.json(body);
});
