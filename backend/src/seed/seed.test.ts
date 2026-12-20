/**
 * Tests of the mock-data generators (no database): the data must satisfy the database rules
 * (max 3 profiles, id formats, licensing) and contain the fixed demo states used in the video.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { demoAccount, generateAccounts, PLAN_PRICES_CENTS, type AccountSeed } from './accounts.js';
import { buildInsertSql } from './bulkInsert.js';
import { generateCatalogue, isAvailable, titleId } from './catalogue.js';
import { loadDemoUsers } from './demoUsers.js';
import { generateHistory, latestProgress, monthKey } from './history.js';
import { createRandom, DAY_MS } from './random.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const demoUsersPath = fileURLToPath(new URL('../../../infra/keycloak/demo-users.json', import.meta.url));
const realmPath = fileURLToPath(new URL('../../../infra/keycloak/nordflix-realm.json', import.meta.url));

describe('random', () => {
  it('is deterministic for the same seed', () => {
    const a = createRandom(7);
    const b = createRandom(7);
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(Array.from({ length: 5 }, () => b.next()));
  });
});

describe('catalogue', () => {
  const titles = generateCatalogue(createRandom(1), { movies: 60, series: 20, now: NOW });

  it('creates unique ids in the validator format t-NNNNNN', () => {
    expect(new Set(titles.map((t) => t._id)).size).toBe(titles.length);
    for (const title of titles) expect(title._id).toMatch(/^t-\d{6}$/);
    expect(titleId(42)).toBe('t-000042');
  });

  it('gives every title integer year/age, genres and at least one licence window', () => {
    for (const title of titles) {
      expect(Number.isInteger(title.year)).toBe(true);
      expect(Number.isInteger(title.ageRating)).toBe(true);
      expect(title.genres.length).toBeGreaterThan(0);
      expect(title.availability.length).toBeGreaterThan(0);
    }
  });

  it('gives series episodes and movies a video', () => {
    for (const title of titles) {
      if (title.type === 'movie') expect(title.video?.key).toMatch(/^videos\//);
      else expect(title.seasons?.[0]?.episodes.length).toBeGreaterThan(0);
    }
  });

  it('applies the showcase licensing used in the demo', () => {
    const byId = new Map(titles.map((t) => [t._id, t]));
    expect(isAvailable(byId.get('t-000001')!, 'FI', NOW)).toBe(true);
    expect(isAvailable(byId.get('t-000001')!, 'NO', NOW)).toBe(false); // starts in the future
    expect(isAvailable(byId.get('t-000005')!, 'DK', NOW)).toBe(false); // expired
    expect(isAvailable(byId.get('t-000006')!, 'IS', NOW)).toBe(true);
    expect(isAvailable(byId.get('t-000006')!, 'FI', NOW)).toBe(false); // Iceland only
  });

  it('has unique slugs', () => {
    expect(new Set(titles.map((t) => t.slug)).size).toBe(titles.length);
  });
});

describe('accounts', () => {
  const accounts = generateAccounts(createRandom(2), 'fi', 300, NOW);

  it('respects the 3-profile limit with unique names per account', () => {
    for (const account of accounts) {
      expect(account.profiles.length).toBeGreaterThanOrEqual(1);
      expect(account.profiles.length).toBeLessThanOrEqual(3);
      expect(new Set(account.profiles.map((p) => p.name)).size).toBe(account.profiles.length);
    }
  });

  it('keeps every account in its region and gives unique emails', () => {
    expect(accounts.every((a) => a.region === 'fi' && a.country === 'FI')).toBe(true);
    expect(new Set(accounts.map((a) => a.email)).size).toBe(accounts.length);
  });

  it('bills one invoice per month at the plan price, never in the future', () => {
    for (const account of accounts) {
      expect(account.invoices.length).toBeGreaterThan(0);
      expect(account.subscription.currentPeriodEnd.getTime()).toBeGreaterThan(NOW.getTime());
      for (const invoice of account.invoices) {
        expect(invoice.amountCents).toBe(PLAN_PRICES_CENTS[invoice.planId]);
        expect(invoice.issuedAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      }
    }
  });

  it('never creates profiles in the future', () => {
    for (const account of accounts) {
      for (const profile of account.profiles) expect(profile.createdAt.getTime()).toBeLessThan(NOW.getTime());
    }
  });

  it('stores only the last 4 card digits', () => {
    for (const account of accounts) expect(account.paymentMethod.last4).toMatch(/^\d{4}$/);
  });
});

describe('demo users', () => {
  it('match the Keycloak realm file (same ids and emails)', async () => {
    const demoUsers = await loadDemoUsers(demoUsersPath);
    const realm = JSON.parse(readFileSync(realmPath, 'utf8')) as { users: Array<{ id: string; email: string }> };
    expect(realm.users.map((u) => [u.id, u.email])).toEqual(demoUsers.map((u) => [u.id, u.email]));
  });

  it('Anna gets the Fig 2/Fig 5 wireframe state', async () => {
    const anna = (await loadDemoUsers(demoUsersPath)).find((u) => u.email === 'anna.virtanen@example.com')!;
    const account = demoAccount(anna as Parameters<typeof demoAccount>[0], NOW);
    expect(account.keycloakUserId).toBe('00000000-0000-4000-8000-000000000001');
    expect(account.profiles.map((p) => p.name)).toEqual(['Anna', 'Mikko', 'Jorma']);
    expect(account.subscription.planId).toBe('standard');
    expect(account.invoices.map((i) => i.planId)).toEqual(['basic', 'basic', 'standard', 'standard']);
    expect(account.paymentMethod.last4).toBe('4242');
    expect(account.events.some((e) => e.eventType === 'plan_changed' && e.fromPlan === 'basic' && e.toPlan === 'standard')).toBe(true);
  });
});

describe('history', () => {
  it('gives Anna "Silent Harbour" E3 at 20:24 and never touches non-consenting accounts', async () => {
    const random = createRandom(3);
    const titles = generateCatalogue(random, { movies: 40, series: 15, now: NOW });
    const anna = (await loadDemoUsers(demoUsersPath)).find((u) => u.email === 'anna.virtanen@example.com')!;
    const annaAccount = demoAccount(anna as Parameters<typeof demoAccount>[0], NOW);
    const others = generateAccounts(random, 'fi', 60, NOW);
    const noConsent: AccountSeed = { ...others[0]!, consentWatchHistory: false };
    const result = generateHistory(random, [annaAccount, noConsent, ...others.slice(1)], titles, NOW);

    const annaProfile = annaAccount.profiles[0]!.id;
    const e3 = result.progress.find((p) => p.profileId === annaProfile && p.episodeId === 't-000001-s1e3');
    expect(e3?.positionSec).toBe(1224);
    expect(e3?.completed).toBe(false);
    // Only the fixed demo sessions touch Silent Harbour for Anna's main profile.
    expect(result.history.filter((h) => h.profileId === annaProfile && h.titleId === 't-000001')).toHaveLength(3);

    const noConsentProfiles = new Set(noConsent.profiles.map((p) => p.id));
    expect(result.history.some((h) => noConsentProfiles.has(h.profileId))).toBe(false);

    for (const row of result.history) {
      expect(row.month).toBe(monthKey(row.watchedAt));
      expect(row.watchedAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
  });

  it('progress keeps only the newest session per title/episode', () => {
    const base = { profileId: 'p', month: '2026-12', titleId: 't-000009', episodeId: '', durationSec: 5700, device: 'tv', country: 'FI' as const };
    const progress = latestProgress([
      { ...base, watchedAt: new Date(NOW.getTime() - 2 * DAY_MS), positionSec: 100 },
      { ...base, watchedAt: new Date(NOW.getTime() - DAY_MS), positionSec: 900 },
    ]);
    expect(progress).toHaveLength(1);
    expect(progress[0]!.positionSec).toBe(900);
  });
});

describe('buildInsertSql', () => {
  it('numbers placeholders row by row', () => {
    expect(buildInsertSql('t', ['a', 'b'], 2)).toBe('INSERT INTO t (a, b) VALUES ($1, $2), ($3, $4)');
  });
});
