/** Only the account owner can read or change billing on their PostgreSQL shard. */
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireRole } from '../auth/middleware.js';
import { findOrProvisionAccount } from '../services/accounts.js';
import { changePlan, getSubscription, saveCard, setCancellation } from '../services/subscription.js';

export const subscriptionRouter = Router();
subscriptionRouter.use('/subscription', requireRole('account_owner'));

const changeBody = z.strictObject({
  planId: z.enum(['basic', 'standard', 'premium']),
  version: z.number().int().min(0),
});
const cancelBody = z.strictObject({ version: z.number().int().positive(), cancel: z.boolean().default(true) });
const cardBody = z.strictObject({ brand: z.enum(['Visa', 'Mastercard']), last4: z.string().regex(/^\d{4}$/) });

subscriptionRouter.get('/subscription', async (req, res) => {
  const user = currentUser(req);
  const { account } = await findOrProvisionAccount(user);
  res.json(await getSubscription(user, account.id));
});

subscriptionRouter.post('/subscription/change', async (req, res) => {
  const { planId, version } = changeBody.parse(req.body);
  const user = currentUser(req);
  const { account } = await findOrProvisionAccount(user);
  await changePlan(user, account.id, planId, version);
  res.sendStatus(204);
});

subscriptionRouter.post('/subscription/cancel', async (req, res) => {
  const { version, cancel } = cancelBody.parse(req.body);
  const user = currentUser(req);
  const { account } = await findOrProvisionAccount(user);
  await setCancellation(user, account.id, version, cancel);
  res.sendStatus(204);
});

subscriptionRouter.put('/subscription/payment-method', async (req, res) => {
  const input = cardBody.parse(req.body);
  const user = currentUser(req);
  const { account } = await findOrProvisionAccount(user);
  await saveCard(user, account.id, input);
  res.sendStatus(204);
});
