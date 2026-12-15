/**
 * Pure viewing rules: licensing windows, entitlement, resume point, Continue watching,
 * search filter construction. No database needed.
 */
import { describe, expect, it, vi } from 'vitest';

// catalogue.ts imports the database modules; only its pure buildSearchFilter is tested here.
vi.mock('../db/mongo.js', () => ({ titlesCollection: vi.fn() }));
vi.mock('../db/minio.js', () => ({ presignedGetUrl: vi.fn() }));

const { buildSearchFilter } = await import('./catalogue.js');
const { checkEntitlement, isLicensed, licenceWindow, licensedFilter, KIDS_MAX_AGE_RATING } = await import('./licensing.js');
const { continueWatching, isCompleted, playables, resumePoint } = await import('./progress.js');
const { episodeLabel } = await import('./playback.js');
import type { SubscriptionSummaryDto } from '../types/api.js';
import type { TitleDocument } from '../types/catalogue.js';
import type { ProgressRow } from './progress.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000);

/** A 1-season, 3-episode series licensed in FI (open-ended) and NO (from next month). */
const series: TitleDocument = {
  _id: 't-000001', slug: 'silent-harbour', title: 'Silent Harbour', type: 'series', description: '', year: 2025,
  ageRating: 16, genres: ['Crime'], actors: [], directors: [], audioLanguages: ['fi'], subtitleLanguages: ['fi'],
  seasons: [{
    season: 1,
    episodes: [3, 1, 2].map((n) => ({
      episodeId: `t-000001-s1e${n}`, episode: n, title: `Episode ${n}`, description: '', durationMin: 45,
      video: { bucket: 'media', key: 'videos/episode-45min.mp4', durationSec: 2700 },
    })),
  }],
  artwork: { poster: 'p', backdrop: 'b' },
  availability: [
    { country: 'FI', from: day(-100), until: null },
    { country: 'NO', from: day(30), until: null },
    { country: 'DK', from: day(-300), until: day(-1) },
  ],
  popularity: { FI: 90 }, status: 'published', createdAt: day(-100), updatedAt: day(-100),
};

const movie: TitleDocument = {
  ...series, _id: 't-000004', type: 'movie', title: 'Northern Lights Express', ageRating: 7, seasons: undefined,
  durationMin: 95, video: { bucket: 'media', key: 'videos/movie-95min.mp4', durationSec: 5700 },
};

const row = (titleId: string, episodeId: string, positionSec: number, minutesAgo: number, durationSec = 2700): ProgressRow => ({
  titleId, episodeId, positionSec, durationSec, completed: isCompleted(positionSec, durationSec),
  updatedAt: new Date(NOW.getTime() - minutesAgo * 60_000),
});

const activeSubscription: SubscriptionSummaryDto = {
  version: 1, planId: 'standard', planName: 'Standard', status: 'active', currentPeriodEnd: day(20).toISOString(), cancelAtPeriodEnd: false,
};

describe('licensing', () => {
  it('is licensed only inside an open window', () => {
    expect(isLicensed(series, 'FI', NOW)).toBe(true);
    expect(isLicensed(series, 'NO', NOW)).toBe(false); // starts next month
    expect(isLicensed(series, 'DK', NOW)).toBe(false); // expired yesterday
    expect(isLicensed(series, 'IS', NOW)).toBe(false); // never
    expect(isLicensed({ ...series, status: 'withdrawn' }, 'FI', NOW)).toBe(false);
  });

  it('reports the upcoming window for "coming soon"', () => {
    expect(licenceWindow(series, 'NO', NOW)).toMatchObject({ licensedNow: false, window: { from: day(30) } });
    expect(licenceWindow(series, 'IS', NOW)).toBeNull();
  });

  it('builds the same rule as a MongoDB filter, with a kids age limit', () => {
    const filter = licensedFilter('SE', NOW, true);
    expect(filter).toMatchObject({
      status: 'published',
      availability: { $elemMatch: { country: 'SE', from: { $lte: NOW } } },
      ageRating: { $lte: KIDS_MAX_AGE_RATING },
    });
  });
});

describe('entitlement', () => {
  const base = { title: series, country: 'FI' as const, isKidsProfile: false, now: NOW };

  it('allows an active subscription in a licensed country', () => {
    expect(checkEntitlement({ ...base, subscription: activeSubscription })).toBeNull();
    expect(checkEntitlement({ ...base, subscription: { ...activeSubscription, status: 'past_due' } })).toBeNull();
  });

  it('refuses cancelled, expired or missing subscriptions first', () => {
    expect(checkEntitlement({ ...base, subscription: { ...activeSubscription, status: 'cancelled' } })).toBe('SUBSCRIPTION_INACTIVE');
    expect(checkEntitlement({ ...base, subscription: { ...activeSubscription, currentPeriodEnd: day(-1).toISOString() } })).toBe('SUBSCRIPTION_INACTIVE');
    expect(checkEntitlement({ ...base, subscription: null })).toBe('SUBSCRIPTION_INACTIVE');
  });

  it('refuses titles not licensed in the country and adult titles on kids profiles', () => {
    expect(checkEntitlement({ ...base, country: 'NO', subscription: activeSubscription })).toBe('NOT_AVAILABLE_IN_COUNTRY');
    expect(checkEntitlement({ ...base, isKidsProfile: true, subscription: activeSubscription })).toBe('KIDS_RESTRICTED');
    expect(checkEntitlement({ ...base, title: movie, isKidsProfile: true, subscription: activeSubscription })).toBeNull();
  });
});

describe('resume point', () => {
  it('orders episodes and labels them', () => {
    expect(playables(series).map((item) => item.label)).toEqual(['S1 E1', 'S1 E2', 'S1 E3']);
    expect(playables(movie)).toHaveLength(1);
  });

  it('resumes an unfinished episode at its position (Anna: E3 at 20:24)', () => {
    const rows = [row('t-000001', 't-000001-s1e1', 2700, 300), row('t-000001', 't-000001-s1e2', 2700, 200), row('t-000001', 't-000001-s1e3', 1224, 100)];
    expect(resumePoint(series, rows)).toEqual({ episodeId: 't-000001-s1e3', label: 'S1 E3', positionSec: 1224, durationSec: 2700 });
  });

  it('moves to the next episode after a finished one, and to nothing after the last', () => {
    expect(resumePoint(series, [row('t-000001', 't-000001-s1e1', 2690, 10)])).toMatchObject({ episodeId: 't-000001-s1e2', positionSec: 0 });
    expect(resumePoint(series, [row('t-000001', 't-000001-s1e3', 2700, 10)])).toBeNull();
    expect(resumePoint(series, [])).toBeNull();
  });

  it('uses the newest row, not the furthest episode (last write wins)', () => {
    const rows = [row('t-000001', 't-000001-s1e3', 600, 50), row('t-000001', 't-000001-s1e1', 300, 5)];
    expect(resumePoint(series, rows)).toMatchObject({ episodeId: 't-000001-s1e1', positionSec: 300 });
  });
});

describe('continue watching', () => {
  it('lists started titles newest first and skips finished or unlicensed ones', () => {
    const rows = [
      row('t-000001', 't-000001-s1e3', 1224, 60),
      row('t-000004', '', 3100, 10, 5700),
      row('t-000009', '', 100, 5, 5700), // not in the licensed map -> skipped
    ];
    const titles = new Map([['t-000001', series], ['t-000004', movie]]);
    const entries = continueWatching(rows, titles);
    expect(entries.map((entry) => entry.title._id)).toEqual(['t-000004', 't-000001']);
    expect(entries[0]!.resume).toMatchObject({ episodeId: '', positionSec: 3100 });

    const finished = continueWatching([row('t-000004', '', 5690, 1, 5700)], titles);
    expect(finished).toEqual([]);
  });
});

describe('search filter', () => {
  const options = { country: 'FI' as const, now: NOW, kids: false, limit: 40, offset: 0 };

  it('combines licensing, chips and full-text search', () => {
    const filter = buildSearchFilter({ ...options, q: 'tennis', type: 'movie', genre: 'Sports', year: 2024, lang: 'fi' });
    expect(filter).toMatchObject({ type: 'movie', genres: 'Sports', year: 2024, audioLanguages: 'fi', $text: { $search: 'tennis' } });
    expect(filter.availability).toBeDefined();
  });

  it('falls back to a safe prefix regex (special characters escaped)', () => {
    const filter = buildSearchFilter({ ...options, q: 'Tenn(' }, 'prefix');
    const pattern = (filter.$or as Array<{ title: RegExp }>)[0]!.title;
    expect(pattern.test('Tenn( club')).toBe(true);
    expect(pattern.test('Kings of Tenn(')).toBe(true);
    expect(pattern.test('Atenn(')).toBe(false);
  });
});

describe('episode label', () => {
  it('reads season and episode from the id', () => {
    expect(episodeLabel('t-000001-s2e10')).toBe('S2 E10');
    expect(episodeLabel('')).toBe('');
  });
});
