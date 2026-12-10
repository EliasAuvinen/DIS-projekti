/**
 * Nordflix mock-data seed. Fills every store with linked, consistent data:
 *
 *   PostgreSQL pg-fi / pg-se  accounts, profiles, subscriptions, payment methods, invoices, events, watch lists
 *                             (each account on the shard of its home region = partitioning)
 *   MongoDB rs0               catalogue titles with per-country licensing
 *   Cassandra                 watch history (partition per profile + month) and progress
 *   MinIO minio-a (-> b)      generated sample videos and artwork
 *
 * Usage:  npm run seed [-- --reset] [-- --skip-media]
 *   --reset       delete existing seeded data first (otherwise the seed refuses to run twice)
 *   --skip-media  do not generate/upload videos and artwork
 *   --dry-run     only generate the data in memory and print volumes (no database needed)
 * Env:    SEED_ACCOUNTS_PER_REGION (default 1000), SEED_MOVIES (280), SEED_SERIES (110),
 *         FFMPEG_FONT_FILE (font for burned-in text), plus the normal backend settings.
 */
import { fakerEN, fakerFI, fakerSV } from '@faker-js/faker';
import { config } from '../config.js';
import { cassandra, closeCassandra, cql, cqlMany } from '../db/cassandra.js';
import { closeMongo, titlesCollection } from '../db/mongo.js';
import { closePostgres, getShard } from '../db/postgres.js';
import { COUNTRIES, REGIONS, type Region } from '../regions.js';
import type { TitleDocument } from '../types/catalogue.js';
import { demoAccount, generateAccounts, type AccountSeed } from './accounts.js';
import { bulkInsert } from './bulkInsert.js';
import { generateCatalogue, isAvailable } from './catalogue.js';
import { loadDemoUsers } from './demoUsers.js';
import { generateHistory, type HistoryResult } from './history.js';
import { seedArtwork, seedVideos } from './media.js';
import { createRandom } from './random.js';

const SEED = 20261210;
const args = new Set(process.argv.slice(2));
const reset = args.has('--reset');
const skipMedia = args.has('--skip-media');
const dryRun = args.has('--dry-run');
const accountsPerRegion = Number(process.env.SEED_ACCOUNTS_PER_REGION ?? 1000);
const movieCount = Number(process.env.SEED_MOVIES ?? 280);
const seriesCount = Number(process.env.SEED_SERIES ?? 110);

const started = Date.now();
/** Prints a progress line with elapsed seconds. */
function log(message: string): void {
  console.log(`[seed ${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${message}`);
}

/**
 * Refuses to seed twice unless --reset is given; with --reset, empties every store.
 * @throws if data exists and --reset was not given
 */
async function prepareStores(): Promise<void> {
  const counts = await Promise.all(REGIONS.map(async (region) => Number((await getShard(region).read<{ n: string }>('SELECT count(*) AS n FROM accounts'))[0]?.n ?? 0)));
  const titles = await titlesCollection();
  const titleCount = await titles.estimatedDocumentCount();
  const alreadySeeded = counts.some((count) => count > 0) || titleCount > 0;
  if (alreadySeeded && !reset) {
    throw new Error(`Stores already contain data (accounts ${counts.join('/')}, titles ${titleCount}). Run with --reset to replace it.`);
  }
  if (!reset) return;

  log('--reset: emptying PostgreSQL shards, MongoDB catalogue and Cassandra tables');
  for (const region of REGIONS) {
    await getShard(region).write('TRUNCATE accounts, invoices, subscription_events RESTART IDENTITY CASCADE');
  }
  await titles.deleteMany({});
  await cql('TRUNCATE watch_history_by_profile_month');
  await cql('TRUNCATE progress_by_profile');
}

/**
 * Writes all accounts of one region to that region's primary in one transaction.
 * @param region - shard to write to
 * @param accounts - accounts of that region only
 * @param watchlist - watch-list rows of those accounts' profiles
 */
async function writeShard(region: Region, accounts: AccountSeed[], watchlist: HistoryResult['watchlist']): Promise<void> {
  const shard = getShard(region);
  await shard.transaction(async (client) => {
    await bulkInsert(client, 'accounts',
      ['id', 'keycloak_user_id', 'email', 'full_name', 'country', 'region', 'consent_watch_history', 'created_at'],
      accounts.map((a) => [a.id, a.keycloakUserId, a.email, a.fullName, a.country, a.region, a.consentWatchHistory, a.createdAt]));

    // Profiles are inserted per account in creation order; the max-3 trigger checks each row.
    await bulkInsert(client, 'profiles',
      ['id', 'account_id', 'name', 'avatar', 'display_language', 'subtitle_language', 'is_kids', 'created_at'],
      accounts.flatMap((a) => a.profiles.map((p) => [p.id, p.accountId, p.name, p.avatar, p.displayLanguage, p.subtitleLanguage, p.isKids, p.createdAt])));

    await bulkInsert(client, 'subscriptions',
      ['id', 'account_id', 'plan_id', 'status', 'started_at', 'current_period_end', 'cancel_at_period_end'],
      accounts.map((a) => [a.subscription.id, a.id, a.subscription.planId, a.subscription.status, a.subscription.startedAt, a.subscription.currentPeriodEnd, a.subscription.cancelAtPeriodEnd]));

    await bulkInsert(client, 'payment_methods',
      ['id', 'account_id', 'provider_customer_id', 'brand', 'last4', 'exp_month', 'exp_year', 'is_default'],
      accounts.map((a) => [a.paymentMethod.id, a.id, a.paymentMethod.providerCustomerId, a.paymentMethod.brand, a.paymentMethod.last4, a.paymentMethod.expMonth, a.paymentMethod.expYear, true]));

    await bulkInsert(client, 'invoices',
      ['id', 'account_id', 'plan_id', 'amount_cents', 'status', 'period_start', 'period_end', 'issued_at'],
      accounts.flatMap((a) => a.invoices.map((i) => [i.id, a.id, i.planId, i.amountCents, i.status, i.periodStart, i.periodEnd, i.issuedAt])));

    await bulkInsert(client, 'subscription_events',
      ['account_id', 'event_type', 'from_plan', 'to_plan', 'created_at'],
      accounts.flatMap((a) => a.events.map((e) => [a.id, e.eventType, e.fromPlan, e.toPlan, e.createdAt])));

    await bulkInsert(client, 'watchlist', ['profile_id', 'title_id', 'added_at'],
      watchlist.map((w) => [w.profileId, w.titleId, w.addedAt]));
  }, 0);
}

/** Prints what would be written to each store (used with --dry-run). */
function printDryRunSummary(titles: TitleDocument[], accountsByRegion: Map<Region, AccountSeed[]>, generated: HistoryResult, now: Date): void {
  const table: Record<string, Record<string, number | string>> = {};
  for (const [region, accounts] of accountsByRegion) {
    table[`PostgreSQL ${region}`] = {
      accounts: accounts.length,
      profiles: accounts.reduce((n, a) => n + a.profiles.length, 0),
      invoices: accounts.reduce((n, a) => n + a.invoices.length, 0),
      events: accounts.reduce((n, a) => n + a.events.length, 0),
    };
  }
  table['MongoDB titles'] = { movies: titles.filter((t) => t.type === 'movie').length, series: titles.filter((t) => t.type === 'series').length,
    episodes: titles.reduce((n, t) => n + (t.seasons ?? []).reduce((m, s) => m + s.episodes.length, 0), 0) };
  for (const country of COUNTRIES) {
    table[`  available in ${country}`] = { titles: titles.filter((t) => isAvailable(t, country, now)).length,
      tennis: titles.filter((t) => isAvailable(t, country, now) && /tennis/i.test(`${t.title} ${t.description}`)).length };
  }
  table['Cassandra'] = { history: generated.history.length, progress: generated.progress.length };
  table['PostgreSQL watchlist'] = { rows: generated.watchlist.length };
  console.table(table);
}

/** Runs the whole seed. */
async function main(): Promise<void> {
  const now = new Date();
  const random = createRandom(SEED);
  for (const faker of [fakerFI, fakerSV, fakerEN]) faker.seed(SEED);

  if (!dryRun) await prepareStores();

  // ---------------------------------------------------------------- generate (in memory)
  const titles = generateCatalogue(random, { movies: movieCount, series: seriesCount, now });
  const demoUsers = await loadDemoUsers(config.DEMO_USERS_FILE);
  const accountsByRegion = new Map<Region, AccountSeed[]>();
  for (const region of REGIONS) {
    const demo = demoUsers
      .filter((user) => user.account && (user.country === 'FI' ? 'fi' : 'se') === region)
      .map((user) => demoAccount(user as Parameters<typeof demoAccount>[0], now));
    accountsByRegion.set(region, [...demo, ...generateAccounts(random, region, accountsPerRegion, now)]);
  }
  const allAccounts = [...accountsByRegion.values()].flat();
  const { history, progress, watchlist } = generateHistory(random, allAccounts, titles, now);
  log(`generated ${titles.length} titles, ${allAccounts.length} accounts, ${history.length} history rows, ${progress.length} progress rows`);
  if (dryRun) {
    printDryRunSummary(titles, accountsByRegion, { history, progress, watchlist }, now);
    return;
  }

  // ---------------------------------------------------------------- MongoDB
  const collection = await titlesCollection();
  await collection.insertMany(titles, { ordered: false });
  log(`MongoDB: inserted ${titles.length} titles (${titles.filter((t) => t.type === 'series').length} series)`);

  // ---------------------------------------------------------------- PostgreSQL, one shard per region
  const profileRegion = new Map(allAccounts.flatMap((a) => a.profiles.map((p) => [p.id, a.region] as const)));
  for (const region of REGIONS) {
    const accounts = accountsByRegion.get(region)!;
    await writeShard(region, accounts, watchlist.filter((w) => profileRegion.get(w.profileId) === region));
    log(`PostgreSQL ${region}: ${accounts.length} accounts, ${accounts.reduce((n, a) => n + a.profiles.length, 0)} profiles, ${accounts.reduce((n, a) => n + a.invoices.length, 0)} invoices`);
  }

  // ---------------------------------------------------------------- Cassandra
  await cqlMany(
    `INSERT INTO watch_history_by_profile_month
       (profile_id, month, watched_at, title_id, episode_id, position_sec, duration_sec, device, country)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    history.map((h) => [h.profileId, h.month, h.watchedAt, h.titleId, h.episodeId, h.positionSec, h.durationSec, h.device, h.country]),
  );
  log(`Cassandra: inserted ${history.length} history rows`);
  // USING TIMESTAMP = session time, so a later real write from the player always wins (last-write-wins).
  await cqlMany(
    `INSERT INTO progress_by_profile
       (profile_id, title_id, episode_id, position_sec, duration_sec, completed, device, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) USING TIMESTAMP ?`,
    progress.map((p) => [p.profileId, p.titleId, p.episodeId, p.positionSec, p.durationSec, p.completed, p.device, p.updatedAt,
      cassandra.types.Long.fromNumber(p.updatedAt.getTime() * 1000)]), // write time in microseconds
  );
  log(`Cassandra: inserted ${progress.length} progress rows`);

  // ---------------------------------------------------------------- MinIO
  if (skipMedia) {
    log('--skip-media: no videos or artwork uploaded');
  } else {
    const videos = await seedVideos(process.env.FFMPEG_FONT_FILE, log);
    if (videos !== null) log(`MinIO: ${videos} new video(s) uploaded`);
    await seedArtwork(titles, log);
  }

  log('done');
}

main()
  .catch((error: unknown) => {
    console.error('[seed] failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([closePostgres(), closeMongo(), closeCassandra()]);
  });
