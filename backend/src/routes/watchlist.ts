/**
 * Watch list API ("My list", Fig 3-4).
 * Databases: PostgreSQL (`watchlist` on the account's regional shard), MongoDB (title details).
 *
 *   GET    /api/watchlist            saved titles of the watching profile
 *   PUT    /api/watchlist/:titleId   add (idempotent)  -> 204
 *   DELETE /api/watchlist/:titleId   remove (idempotent) -> 204
 */
import { Router } from 'express';
import { requireRole } from '../auth/middleware.js';
import { requireProfile } from '../services/profileContext.js';
import { addToWatchlist, listWatchlist, removeFromWatchlist } from '../services/watchlist.js';
import { titleIdSchema } from './catalogue.js';
import { countryOf } from './country.js';

export const watchlistRouter = Router();
watchlistRouter.use('/watchlist', requireRole('account_owner', 'profile_user'));

watchlistRouter.get('/watchlist', async (req, res) => {
  const context = await requireProfile(req);
  res.json(await listWatchlist(context, countryOf(req)));
});

watchlistRouter.put('/watchlist/:titleId', async (req, res) => {
  const titleId = titleIdSchema.parse(req.params.titleId);
  await addToWatchlist(await requireProfile(req), titleId);
  res.status(204).end();
});

watchlistRouter.delete('/watchlist/:titleId', async (req, res) => {
  const titleId = titleIdSchema.parse(req.params.titleId);
  await removeFromWatchlist(await requireProfile(req), titleId);
  res.status(204).end();
});
