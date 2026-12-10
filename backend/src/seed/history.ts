/**
 * Generates Cassandra watch history and progress, and PostgreSQL watch-list rows, for seeded profiles.
 *
 * - Only profiles of accounts that consented to watch-history tracking get history (Part 1, 5.1).
 * - Titles are picked among those licensed in the account's home country, popular ones more often.
 * - Series are watched in episode order. Progress = the latest session per title/episode.
 * - The first profile of every demo account gets a fixed, recent state used in the video
 *   (e.g. Anna: "Silent Harbour" E1-E2 finished, E3 stopped at 20:24).
 * Pure function: no database access.
 */
import type { Country } from '../regions.js';
import type { TitleDocument } from '../types/catalogue.js';
import type { AccountSeed } from './accounts.js';
import { isAvailable } from './catalogue.js';
import { DAY_MS, type Random } from './random.js';

export interface HistoryRow {
  profileId: string;
  month: string; // YYYY-MM
  watchedAt: Date;
  titleId: string;
  episodeId: string; // '' for movies
  positionSec: number;
  durationSec: number;
  device: string;
  country: Country;
}

export interface ProgressRow {
  profileId: string;
  titleId: string;
  episodeId: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  device: string;
  updatedAt: Date;
}

export interface WatchlistRow {
  profileId: string;
  titleId: string;
  addedAt: Date;
}

/** One playable item: a movie, or one episode of a series. */
interface Playable {
  titleId: string;
  episodeId: string;
  durationSec: number;
}

const DEVICES = { tv: 45, web: 25, mobile: 20, tablet: 10 } as const;
const HISTORY_MONTHS = 6;
/** Showcase series whose state is fixed for demo profiles (see demoSessions). */
const DEMO_SERIES_ID = 't-000001';

/** Lists the playables of a title in viewing order. */
function playablesOf(title: TitleDocument): Playable[] {
  if (title.type === 'movie') {
    return [{ titleId: title._id, episodeId: '', durationSec: title.video?.durationSec ?? 0 }];
  }
  return (title.seasons ?? []).flatMap((season) =>
    season.episodes.map((episode) => ({ titleId: title._id, episodeId: episode.episodeId, durationSec: episode.video.durationSec })),
  );
}

/** "2026-11" for a date (UTC). */
export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Builds a list where each title appears 1-6 times depending on its popularity in `country`,
 * so a uniform pick from it favours popular titles.
 */
function popularityWeightedPool(titles: TitleDocument[], country: Country, now: Date): TitleDocument[] {
  return titles
    .filter((title) => isAvailable(title, country, now))
    .flatMap((title) => Array.from({ length: 1 + Math.floor((title.popularity[country] ?? 0) / 20) }, () => title));
}

/** Fixed recent sessions for the first profile of each demo account. */
function demoSessions(profileId: string, country: Country, now: Date): HistoryRow[] {
  const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * DAY_MS);
  const row = (daysAgo: number, titleId: string, episodeId: string, positionSec: number, durationSec: number, device: string): HistoryRow => ({
    profileId, month: monthKey(at(daysAgo)), watchedAt: at(daysAgo), titleId, episodeId, positionSec, durationSec, device, country,
  });
  return [
    row(5, DEMO_SERIES_ID, 't-000001-s1e1', 2700, 2700, 'tv'),
    row(3, DEMO_SERIES_ID, 't-000001-s1e2', 2700, 2700, 'tv'),
    row(1, DEMO_SERIES_ID, 't-000001-s1e3', 1224, 2700, 'web'), // "Resume E3 (20:24)" in Fig 4
    row(2, 't-000004', '', 3100, 5700, 'tablet'),
  ];
}

export interface HistoryResult {
  history: HistoryRow[];
  progress: ProgressRow[];
  watchlist: WatchlistRow[];
}

/**
 * Generates history, progress and watch lists for all profiles of the given accounts.
 * @param random - deterministic generator
 * @param accounts - seeded accounts (with profiles)
 * @param titles - the catalogue
 * @param now - reference "today"
 */
export function generateHistory(random: Random, accounts: AccountSeed[], titles: TitleDocument[], now: Date): HistoryResult {
  const pools = new Map<Country, TitleDocument[]>();
  const playables = new Map(titles.map((title) => [title._id, playablesOf(title)]));
  const history: HistoryRow[] = [];
  const watchlist: WatchlistRow[] = [];
  const historyStart = new Date(now.getTime() - HISTORY_MONTHS * 30 * DAY_MS);

  for (const account of accounts) {
    const country = account.country;
    if (!pools.has(country)) pools.set(country, popularityWeightedPool(titles, country, now));
    const pool = pools.get(country)!;
    if (pool.length === 0) continue;

    account.profiles.forEach((profile, profileIndex) => {
      const isDemoMainProfile = account.isDemo && profileIndex === 0;

      // Watch list ("My list"): a few titles per profile.
      for (const title of random.sample([...new Set(pool)], random.int(0, 8))) {
        watchlist.push({ profileId: profile.id, titleId: title._id, addedAt: random.dateBetween(profile.createdAt, now) });
      }

      if (!account.consentWatchHistory) return;

      // Session times first, then walk through them in order so series advance episode by episode.
      const from = profile.createdAt > historyStart ? profile.createdAt : historyStart;
      const months = Math.max(1, Math.round((now.getTime() - from.getTime()) / (30 * DAY_MS)));
      const sessionCount = months * (profile.isKids ? random.int(2, 6) : random.int(3, 12));
      const times = Array.from({ length: sessionCount }, () => random.dateBetween(from, now)).sort((a, b) => a.getTime() - b.getTime());
      const nextEpisode = new Map<string, number>();

      for (const watchedAt of times) {
        let title = random.pick(pool);
        if (isDemoMainProfile && title._id === DEMO_SERIES_ID) title = random.pick(pool.filter((t) => t._id !== DEMO_SERIES_ID));
        const items = playables.get(title._id) ?? [];
        if (items.length === 0) continue;
        const index = Math.min(nextEpisode.get(title._id) ?? 0, items.length - 1);
        const item = items[index]!;
        const completed = random.chance(0.7);
        if (completed) nextEpisode.set(title._id, index + 1);
        history.push({
          profileId: profile.id,
          month: monthKey(watchedAt),
          watchedAt,
          titleId: item.titleId,
          episodeId: item.episodeId,
          positionSec: completed ? item.durationSec : random.int(60, Math.max(61, item.durationSec - 120)),
          durationSec: item.durationSec,
          device: random.weighted(DEVICES),
          country,
        });
      }

      if (isDemoMainProfile) history.push(...demoSessions(profile.id, country, now));
    });
  }

  return { history, progress: latestProgress(history), watchlist };
}

/**
 * Derives the progress table from the history: the newest session per profile/title/episode.
 * @param history - all history rows
 */
export function latestProgress(history: HistoryRow[]): ProgressRow[] {
  const latest = new Map<string, HistoryRow>();
  for (const row of history) {
    const key = `${row.profileId}|${row.titleId}|${row.episodeId}`;
    const current = latest.get(key);
    if (!current || current.watchedAt < row.watchedAt) latest.set(key, row);
  }
  return [...latest.values()].map((row) => ({
    profileId: row.profileId,
    titleId: row.titleId,
    episodeId: row.episodeId,
    positionSec: row.positionSec,
    durationSec: row.durationSec,
    completed: row.positionSec >= row.durationSec - 60,
    device: row.device,
    updatedAt: row.watchedAt,
  }));
}
