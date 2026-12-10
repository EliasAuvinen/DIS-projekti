/**
 * "My list" — saved titles per profile (Fig 3-4).
 * Database: PostgreSQL `watchlist` table on the account's regional shard (decision recorded in
 * CLAUDE.md); title details come from MongoDB.
 */
import { titlesCollection } from '../db/mongo.js';
import { getShard } from '../db/postgres.js';
import type { Country } from '../regions.js';
import type { WatchlistResponse } from '../types/api.js';
import type { TitleDocument } from '../types/catalogue.js';
import { getTitleDocument, toCards } from './catalogue.js';
import { isLicensed, KIDS_MAX_AGE_RATING } from './licensing.js';
import type { ProfileContext } from './profileContext.js';

/**
 * Lists the profile's saved titles, newest first. Titles no longer licensed in the country stay
 * on the list but are flagged (`licensedNow: false`).
 * @param context - watching profile
 * @param country - viewer's country
 */
export async function listWatchlist(context: ProfileContext, country: Country): Promise<WatchlistResponse> {
  const rows = await getShard(context.user.region).read<{ title_id: string; added_at: Date }>(
    'SELECT title_id, added_at FROM watchlist WHERE profile_id = $1 ORDER BY added_at DESC',
    [context.profile.id],
  );
  if (rows.length === 0) return { items: [] };

  const documents = await (await titlesCollection()).find({ _id: { $in: rows.map((row) => row.title_id) }, status: 'published' }).toArray();
  const visible = documents.filter((title) => !context.profile.isKids || title.ageRating <= KIDS_MAX_AGE_RATING);
  const byId = new Map<string, TitleDocument>(visible.map((title) => [title._id, title]));
  const cards = new Map((await toCards(visible)).map((card) => [card.id, card]));
  const now = new Date();

  return {
    items: rows.flatMap((row) => {
      const card = cards.get(row.title_id);
      const title = byId.get(row.title_id);
      if (!card || !title) return []; // removed from the catalogue
      return [{ title: card, addedAt: row.added_at.toISOString(), licensedNow: isLicensed(title, country, now) }];
    }),
  };
}

/**
 * @param context - watching profile
 * @param titleId - title
 * @returns whether the title is on the profile's list
 */
export async function isOnWatchlist(context: ProfileContext, titleId: string): Promise<boolean> {
  const rows = await getShard(context.user.region).read(
    'SELECT 1 FROM watchlist WHERE profile_id = $1 AND title_id = $2',
    [context.profile.id, titleId],
  );
  return rows.length > 0;
}

/**
 * Adds a title to the list (idempotent).
 * @param context - watching profile
 * @param titleId - title; must exist in the catalogue
 * @throws HttpError 404 if the title does not exist
 */
export async function addToWatchlist(context: ProfileContext, titleId: string): Promise<void> {
  await getTitleDocument(titleId);
  await getShard(context.user.region).write(
    'INSERT INTO watchlist (profile_id, title_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [context.profile.id, titleId],
  );
}

/**
 * Removes a title from the list (idempotent).
 * @param context - watching profile
 * @param titleId - title
 */
export async function removeFromWatchlist(context: ProfileContext, titleId: string): Promise<void> {
  await getShard(context.user.region).write(
    'DELETE FROM watchlist WHERE profile_id = $1 AND title_id = $2',
    [context.profile.id, titleId],
  );
}
