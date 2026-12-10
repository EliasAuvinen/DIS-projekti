/**
 * Playback — scenario "Title page and playback" (Fig 4).
 *
 * Start (Part 1, 3.3): subscription from PostgreSQL (account's shard) -> title and licence from
 * MongoDB -> resume position from Cassandra -> presigned, expiring MinIO URL (minio-b if minio-a is down).
 * Progress: upsert in `progress_by_profile` and append to `watch_history_by_profile_month`
 * (consistency ONE: availability over consistency, last write wins).
 */
import { cql } from '../db/cassandra.js';
import { presignedGetUrl } from '../db/minio.js';
import { titlesCollection } from '../db/mongo.js';
import { HttpError } from '../errors.js';
import type { Country } from '../regions.js';
import type { HistoryEntryDto, HistoryResponse, PlaybackStartRequest, PlaybackStartResponse, ProgressRequest, ProgressResponse } from '../types/api.js';
import { subscriptionSummary } from './accounts.js';
import { getTitleDocument } from './catalogue.js';
import { checkEntitlement, type EntitlementDenial } from './licensing.js';
import type { ProfileContext } from './profileContext.js';
import { isCompleted, playables, readProgress, resumePoint } from './progress.js';
import { monthKey } from './months.js';

/** HTTP status and message for each entitlement refusal. 451 = "Unavailable For Legal Reasons". */
const DENIALS: Record<EntitlementDenial, { status: number; message: string }> = {
  SUBSCRIPTION_INACTIVE: { status: 403, message: 'Your subscription is not active. Choose a plan to keep watching.' },
  NOT_AVAILABLE_IN_COUNTRY: { status: 451, message: 'This title is not available in your country right now.' },
  KIDS_RESTRICTED: { status: 403, message: 'This title is not available on a kids profile.' },
};

/**
 * Checks the entitlement and returns a presigned video URL plus the resume position.
 * @param context - user, account and watching profile
 * @param titleId - title to play
 * @param request - optional episode and "from start" flag
 * @param country - viewer's country (home country or demo switcher)
 * @throws HttpError 403/451 if not entitled, 404 for an unknown title or episode
 */
export async function startPlayback(
  context: ProfileContext,
  titleId: string,
  request: PlaybackStartRequest,
  country: Country,
): Promise<PlaybackStartResponse> {
  const now = new Date();
  const [subscription, title, progress] = await Promise.all([
    subscriptionSummary(context.user, context.account.id),
    getTitleDocument(titleId),
    readProgress(context.profile.id, titleId),
  ]);

  const denial = checkEntitlement({ subscription, title, country, isKidsProfile: context.profile.isKids, now });
  if (denial) throw new HttpError(DENIALS[denial].status, denial, DENIALS[denial].message);

  const items = playables(title);
  const episodeId = request.episodeId ?? resumePoint(title, progress)?.episodeId ?? items[0]?.episodeId ?? '';
  const index = items.findIndex((item) => item.episodeId === episodeId);
  const item = items[index];
  if (!item) throw new HttpError(404, 'EPISODE_NOT_FOUND', 'Episode not found in this title');

  const saved = progress.find((row) => row.episodeId === item.episodeId);
  const positionSec = request.fromStart || !saved || saved.completed ? 0 : Math.min(saved.positionSec, item.durationSec);
  const signed = await presignedGetUrl(item.videoKey, item.videoBucket);

  return {
    titleId: title._id,
    title: title.title,
    episodeId: item.episodeId,
    label: item.label ? `${item.label} · ${item.title}` : '',
    videoUrl: signed.url,
    expiresAt: signed.expiresAt.toISOString(),
    servedBy: signed.site,
    positionSec,
    durationSec: item.durationSec,
    nextEpisodeId: items[index + 1]?.episodeId ?? null,
  };
}

/**
 * Saves the player's position (upsert) and, if the account allows it, appends a history entry.
 * The title is not looked up in MongoDB here: this runs every 10 s per viewer and the ids were
 * handed out by startPlayback; the route validates their format.
 * @param context - user, account and watching profile
 * @param input - position report from the player
 * @param country - viewer's country (stored in the history)
 */
export async function saveProgress(context: ProfileContext, input: ProgressRequest, country: Country): Promise<ProgressResponse> {
  const now = new Date();
  const positionSec = Math.min(Math.max(0, Math.round(input.positionSec)), input.durationSec);
  const completed = isCompleted(positionSec, input.durationSec);
  const device = input.device ?? 'web';

  await cql(
    `INSERT INTO progress_by_profile (profile_id, title_id, episode_id, position_sec, duration_sec, completed, device, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [context.profile.id, input.titleId, input.episodeId, positionSec, input.durationSec, completed, device, now],
  );

  const historyRecorded = context.account.consent_watch_history !== false;
  if (historyRecorded) {
    await cql(
      `INSERT INTO watch_history_by_profile_month (profile_id, month, watched_at, title_id, episode_id, position_sec, duration_sec, device, country)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [context.profile.id, monthKey(now), now, input.titleId, input.episodeId, positionSec, input.durationSec, device, country],
    );
  }
  return { saved: true, completed, historyRecorded };
}

/**
 * "S1 E3" for an episode id such as "t-000001-s1e3", '' for movies.
 * @param episodeId - episode id or ''
 */
export function episodeLabel(episodeId: string): string {
  const match = /-s(\d+)e(\d+)$/.exec(episodeId);
  return match ? `S${match[1]} E${match[2]}` : '';
}

/**
 * Reads one month of a profile's watch history: exactly one Cassandra partition (profile_id, month).
 * Title names are added from MongoDB.
 * @param profileId - profile
 * @param month - "YYYY-MM"
 * @param limit - newest entries to return
 */
export async function historyForMonth(profileId: string, month: string, limit = 200): Promise<HistoryResponse> {
  const result = await cql(
    `SELECT watched_at, title_id, episode_id, position_sec, duration_sec, device, country
       FROM watch_history_by_profile_month WHERE profile_id = ? AND month = ? LIMIT ${limit}`,
    [profileId, month],
  );
  const titleIds = [...new Set(result.rows.map((row) => row['title_id'] as string))];
  const titles = titleIds.length
    ? await (await titlesCollection()).find({ _id: { $in: titleIds } }, { projection: { title: 1 } }).toArray()
    : [];
  const names = new Map(titles.map((title) => [title._id, title.title]));

  const entries: HistoryEntryDto[] = result.rows.map((row) => {
    const episodeId = (row['episode_id'] as string | null) ?? '';
    return {
      watchedAt: (row['watched_at'] as Date).toISOString(),
      titleId: row['title_id'] as string,
      title: names.get(row['title_id'] as string) ?? null,
      episodeId,
      label: episodeLabel(episodeId),
      positionSec: (row['position_sec'] as number | null) ?? 0,
      durationSec: (row['duration_sec'] as number | null) ?? 0,
      device: (row['device'] as string | null) ?? '',
      country: (row['country'] as string | null) ?? '',
    };
  });
  return { month, partition: { profileId, month }, entries };
}
