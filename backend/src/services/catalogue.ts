/**
 * Catalogue reads — scenarios "Browse and search" (Fig 3) and "Title page" (Fig 4).
 * Database: MongoDB replica set rs0 (one catalogue for all countries, readPreference nearest);
 * poster/backdrop links are presigned MinIO URLs; progress comes from Cassandra.
 * Every query applies the licensing filter for the viewer's country.
 */
import type { Filter, Sort } from 'mongodb';
import { titlesCollection } from '../db/mongo.js';
import { presignedGetUrl } from '../db/minio.js';
import { HttpError } from '../errors.js';
import type { Country } from '../regions.js';
import type { CatalogueResponse, EpisodeDto, ProgressDto, TitleCardDto, TitleDetailsDto, TitleType } from '../types/api.js';
import type { TitleDocument } from '../types/catalogue.js';
import { KIDS_MAX_AGE_RATING, licenceWindow, licensedFilter } from './licensing.js';
import { resumePoint, type ProgressRow } from './progress.js';

export interface SearchOptions {
  country: Country;
  now: Date;
  kids: boolean;
  q?: string;
  type?: TitleType;
  genre?: string;
  year?: number;
  /** Audio language code, e.g. "fi". */
  lang?: string;
  limit: number;
  offset: number;
}

/** Fields needed for a poster card (keeps list responses small). */
const CARD_PROJECTION = {
  title: 1, type: 1, year: 1, genres: 1, ageRating: 1, durationMin: 1, 'seasons.season': 1, artwork: 1,
} as const;

/** Escapes text for use inside a RegExp. */
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Builds the MongoDB filter for a search: licensing + filter chips + search text.
 * @param options - search options
 * @param textMode - "text": full-text index (whole words, ranked); "prefix": case-insensitive
 *   match on the start of a word in title/actors (used when the text index finds nothing, e.g. "Tenn")
 * @returns the filter
 */
export function buildSearchFilter(options: SearchOptions, textMode: 'text' | 'prefix' = 'text'): Filter<TitleDocument> {
  const filter = licensedFilter(options.country, options.now, options.kids);
  if (options.type) filter.type = options.type;
  if (options.genre) filter.genres = options.genre;
  if (options.year) filter.year = options.year;
  if (options.lang) filter.audioLanguages = options.lang;
  const q = options.q?.trim();
  if (q) {
    if (textMode === 'text') {
      filter.$text = { $search: q };
    } else {
      const pattern = new RegExp(`(^|\\s)${escapeRegex(q)}`, 'i');
      filter.$or = [{ title: pattern }, { actors: pattern }];
    }
  }
  return filter;
}

/**
 * Presigns a MinIO object for the browser; null instead of an error if MinIO is unreachable,
 * so a MinIO outage only hides pictures instead of breaking browsing.
 * @param key - object key, e.g. "artwork/t-000001-poster.svg"
 */
async function presignOrNull(key: string | undefined): Promise<string | null> {
  if (!key) return null;
  try {
    return (await presignedGetUrl(key)).url;
  } catch {
    return null;
  }
}

/**
 * Turns catalogue documents into poster cards with presigned poster URLs.
 * @param titles - documents (at least the CARD_PROJECTION fields)
 */
export async function toCards(titles: TitleDocument[]): Promise<TitleCardDto[]> {
  return Promise.all(titles.map(async (title) => ({
    id: title._id,
    title: title.title,
    type: title.type,
    year: title.year,
    genres: title.genres,
    ageRating: title.ageRating,
    durationMin: title.type === 'movie' ? title.durationMin ?? null : null,
    seasonCount: title.type === 'series' ? title.seasons?.length ?? 0 : null,
    posterUrl: await presignOrNull(title.artwork?.poster),
  })));
}

/**
 * Search with filter chips (Fig 3). Uses the text index; if that finds nothing for a partial word,
 * falls back to a prefix match on title and actors.
 * @param options - search options
 * @returns matching titles (one page), match count, licensed count and chip values
 */
export async function searchCatalogue(options: SearchOptions): Promise<CatalogueResponse> {
  const titles = await titlesCollection();
  const licensed = licensedFilter(options.country, options.now, options.kids);

  let filter = buildSearchFilter(options, 'text');
  let total = await titles.countDocuments(filter);
  if (total === 0 && options.q?.trim()) {
    filter = buildSearchFilter(options, 'prefix');
    total = await titles.countDocuments(filter);
  }
  const ranked = '$text' in filter;
  const sort: Sort = ranked
    ? { score: { $meta: 'textScore' }, [`popularity.${options.country}`]: -1 }
    : { [`popularity.${options.country}`]: -1, title: 1 };

  const [documents, availableInCountry, genres, years, audioLanguages] = await Promise.all([
    titles.find(filter, { projection: ranked ? { ...CARD_PROJECTION, score: { $meta: 'textScore' } } : CARD_PROJECTION })
      .sort(sort).skip(options.offset).limit(options.limit).toArray(),
    titles.countDocuments(licensed),
    titles.distinct('genres', licensed),
    titles.distinct('year', licensed),
    titles.distinct('audioLanguages', licensed),
  ]);

  return {
    country: options.country,
    total,
    availableInCountry,
    items: await toCards(documents as TitleDocument[]),
    filters: {
      genres: (genres as string[]).sort(),
      years: (years as number[]).sort((a, b) => b - a),
      audioLanguages: (audioLanguages as string[]).sort(),
    },
  };
}

/**
 * "Popular in <country>" row: licensed titles by that country's popularity score.
 * @param country - viewer's country
 * @param now - moment for the licence check
 * @param kids - kids profile
 * @param limit - row length
 */
export async function popularTitles(country: Country, now: Date, kids: boolean, limit = 12): Promise<TitleCardDto[]> {
  const titles = await titlesCollection();
  const documents = await titles.find(licensedFilter(country, now, kids), { projection: CARD_PROJECTION })
    .sort({ [`popularity.${country}`]: -1, title: 1 }).limit(limit).toArray();
  return toCards(documents as TitleDocument[]);
}

/**
 * Loads full documents by id, keeping only those licensed in `country` now.
 * @param ids - title ids
 * @param country - viewer's country
 * @param now - moment for the licence check
 * @param kids - kids profile
 */
export async function licensedTitlesByIds(ids: string[], country: Country, now: Date, kids: boolean): Promise<Map<string, TitleDocument>> {
  if (ids.length === 0) return new Map();
  const titles = await titlesCollection();
  const documents = await titles.find({ ...licensedFilter(country, now, kids), _id: { $in: ids } }).toArray();
  return new Map(documents.map((document) => [document._id, document]));
}

/**
 * Loads one full title document.
 * @param titleId - e.g. "t-000001"
 * @throws HttpError 404 if it does not exist or is not published
 */
export async function getTitleDocument(titleId: string): Promise<TitleDocument> {
  const titles = await titlesCollection();
  const document = await titles.findOne({ _id: titleId, status: 'published' });
  if (!document) throw new HttpError(404, 'TITLE_NOT_FOUND', 'Title not found');
  return document;
}

/** Progress row -> API object (null if there is none). */
function toProgressDto(row: ProgressRow | undefined): ProgressDto | null {
  if (!row) return null;
  return { positionSec: row.positionSec, durationSec: row.durationSec, completed: row.completed, updatedAt: row.updatedAt.toISOString() };
}

/**
 * Assembles the title page (Fig 4) from the catalogue document and the profile's progress.
 * Titles that are not licensed in the country are still described (so a bookmarked link explains
 * itself), but `licence.licensedNow` is false and playback will be refused.
 * @param title - catalogue document
 * @param progress - this profile's progress rows for the title
 * @param context - viewer's country, time, kids flag and watch-list membership
 * @throws HttpError 404 for kids profiles and titles above the kids' age rating
 */
export async function buildTitleDetails(
  title: TitleDocument,
  progress: ProgressRow[],
  context: { country: Country; now: Date; kids: boolean; inMyList: boolean },
): Promise<TitleDetailsDto> {
  if (context.kids && title.ageRating > KIDS_MAX_AGE_RATING) {
    throw new HttpError(404, 'TITLE_NOT_FOUND', 'Title not found');
  }
  const byEpisode = new Map(progress.map((row) => [row.episodeId, row]));
  const [card] = await toCards([title]);
  const licence = licenceWindow(title, context.country, context.now);

  const seasons = [...(title.seasons ?? [])].sort((a, b) => a.season - b.season).map((season) => ({
    season: season.season,
    episodes: [...season.episodes].sort((a, b) => a.episode - b.episode).map((episode): EpisodeDto => ({
      episodeId: episode.episodeId,
      season: season.season,
      episode: episode.episode,
      title: episode.title,
      description: episode.description,
      durationMin: episode.durationMin,
      progress: toProgressDto(byEpisode.get(episode.episodeId)),
    })),
  }));

  return {
    ...card!,
    description: title.description,
    actors: title.actors,
    directors: title.directors,
    audioLanguages: title.audioLanguages,
    subtitleLanguages: title.subtitleLanguages,
    backdropUrl: await presignOrNull(title.artwork?.backdrop),
    seasons,
    progress: title.type === 'movie' ? toProgressDto(byEpisode.get('')) : null,
    resume: resumePoint(title, progress),
    inMyList: context.inMyList,
    licence: {
      country: context.country,
      licensedNow: licence?.licensedNow ?? false,
      from: licence?.window.from.toISOString() ?? null,
      until: licence?.window.until?.toISOString() ?? null,
    },
  };
}
