/**
 * Catalogue API — scenarios "Browse and search" (Fig 3) and "Title page" (Fig 4).
 * Databases: MongoDB (catalogue, licensing filter), Cassandra (progress), PostgreSQL (watch list,
 * profile check), MinIO (presigned artwork URLs).
 *
 *   GET /api/catalogue?q=&type=&genre=&year=&lang=&limit=&offset=   search + filter chips
 *   GET /api/catalogue/rows                                          Continue watching, Popular in <country>
 *   GET /api/titles/:id                                              title page with episodes and progress
 *
 * The country is the token's home country, or the demo switcher's X-Demo-Country (DEMO_FEATURES).
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth/middleware.js';
import type { CatalogueRowsResponse } from '../types/api.js';
import { buildTitleDetails, getTitleDocument, licensedTitlesByIds, popularTitles, searchCatalogue, toCards } from '../services/catalogue.js';
import { requireProfile } from '../services/profileContext.js';
import { continueWatching, readProgress } from '../services/progress.js';
import { isOnWatchlist } from '../services/watchlist.js';
import { countryOf } from './country.js';

export const catalogueRouter = Router();
catalogueRouter.use(['/catalogue', '/titles'], requireRole('account_owner', 'profile_user'));

/** Title ids look like "t-000001". */
export const titleIdSchema = z.string().regex(/^t-\d{6}$/, 'Invalid title id');

const searchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  type: z.enum(['movie', 'series']).optional(),
  genre: z.string().trim().max(40).optional(),
  year: z.coerce.number().int().min(1900).max(2100).optional(),
  lang: z.string().trim().regex(/^[a-z]{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

catalogueRouter.get('/catalogue', async (req, res) => {
  const query = searchQuery.parse(req.query);
  const { profile } = await requireProfile(req);
  res.json(await searchCatalogue({ ...query, country: countryOf(req), now: new Date(), kids: profile.isKids }));
});

catalogueRouter.get('/catalogue/rows', async (req, res) => {
  const { profile } = await requireProfile(req);
  const country = countryOf(req);
  const now = new Date();

  const [progress, popular] = await Promise.all([
    readProgress(profile.id),
    popularTitles(country, now, profile.isKids),
  ]);
  // "Continue watching" joins Cassandra progress with MongoDB titles licensed in this country.
  const titles = await licensedTitlesByIds([...new Set(progress.map((row) => row.titleId))], country, now, profile.isKids);
  const entries = continueWatching(progress, titles);
  const cards = await toCards(entries.map((entry) => entry.title));

  const body: CatalogueRowsResponse = {
    country,
    continueWatching: entries.map((entry, index) => ({ title: cards[index]!, resume: entry.resume, updatedAt: entry.updatedAt.toISOString() })),
    popular,
  };
  res.json(body);
});

catalogueRouter.get('/titles/:id', async (req, res) => {
  const titleId = titleIdSchema.parse(req.params.id);
  const context = await requireProfile(req);
  const [title, progress, inMyList] = await Promise.all([
    getTitleDocument(titleId),
    readProgress(context.profile.id, titleId),
    isOnWatchlist(context, titleId),
  ]);
  res.json(await buildTitleDetails(title, progress, { country: countryOf(req), now: new Date(), kids: context.profile.isKids, inMyList }));
});
