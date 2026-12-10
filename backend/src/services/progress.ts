/**
 * Playback progress (Cassandra `progress_by_profile`) and the rules built on it:
 * where "Resume" starts and what appears in "Continue watching" (Fig 3, Fig 4).
 *
 * The rules are pure functions over a title document and that profile's progress rows, so they
 * are unit-tested without a database. Reading the rows is a single-partition query (profile_id).
 */
import { cql } from '../db/cassandra.js';
import type { ResumePointDto } from '../types/api.js';
import type { TitleDocument } from '../types/catalogue.js';

/** A position this close to the end counts as "finished" (credits). Same rule as the seed. */
export const COMPLETED_MARGIN_SEC = 60;

export interface ProgressRow {
  titleId: string;
  /** '' for movies. */
  episodeId: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: Date;
}

/** One playable item: the movie itself or one episode. */
export interface Playable {
  episodeId: string;
  /** "S1 E3" or '' for movies. */
  label: string;
  title: string;
  durationSec: number;
  videoKey: string;
  videoBucket: string;
}

/**
 * @param positionSec - playback position
 * @param durationSec - length of the movie/episode
 * @returns true if the position counts as watched to the end
 */
export function isCompleted(positionSec: number, durationSec: number): boolean {
  return positionSec >= durationSec - COMPLETED_MARGIN_SEC;
}

/**
 * Lists what can be played in a title, in viewing order (movie: one item; series: every episode).
 * Uses the real file length (video.durationSec), so positions always fit inside the file.
 * @param title - catalogue document
 */
export function playables(title: TitleDocument): Playable[] {
  if (title.type === 'movie') {
    if (!title.video) return [];
    return [{ episodeId: '', label: '', title: title.title, durationSec: title.video.durationSec, videoKey: title.video.key, videoBucket: title.video.bucket }];
  }
  return [...(title.seasons ?? [])]
    .sort((a, b) => a.season - b.season)
    .flatMap((season) => [...season.episodes]
      .sort((a, b) => a.episode - b.episode)
      .map((episode) => ({
        episodeId: episode.episodeId,
        label: `S${season.season} E${episode.episode}`,
        title: episode.title,
        durationSec: episode.video.durationSec,
        videoKey: episode.video.key,
        videoBucket: episode.video.bucket,
      })));
}

/**
 * Where "Resume" should start for a title.
 * - Nothing watched yet: null (start at the beginning).
 * - Latest watched item unfinished: that item at its position.
 * - Latest watched episode finished: the next episode from 0.
 * - Everything finished: null.
 * @param title - catalogue document
 * @param rows - this profile's progress rows (any titles; others are ignored)
 */
export function resumePoint(title: TitleDocument, rows: ProgressRow[]): ResumePointDto | null {
  const items = playables(title);
  const latest = rows
    .filter((row) => row.titleId === title._id)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  if (!latest) return null;

  const index = items.findIndex((item) => item.episodeId === latest.episodeId);
  const current = items[index];
  if (!current) return null; // episode no longer in the catalogue
  if (!latest.completed) {
    return { episodeId: current.episodeId, label: current.label, positionSec: latest.positionSec, durationSec: current.durationSec };
  }
  const next = items[index + 1];
  return next ? { episodeId: next.episodeId, label: next.label, positionSec: 0, durationSec: next.durationSec } : null;
}

/**
 * Builds the "Continue watching" row: one entry per started title, newest first.
 * Titles not licensed in the viewer's country are left out by the caller via `titles`.
 * @param rows - this profile's progress rows
 * @param titles - catalogue documents of the titles that may be shown, by id
 * @param limit - maximum entries
 */
export function continueWatching(
  rows: ProgressRow[],
  titles: Map<string, TitleDocument>,
  limit = 10,
): Array<{ title: TitleDocument; resume: ResumePointDto; updatedAt: Date }> {
  const latestPerTitle = new Map<string, Date>();
  for (const row of rows) {
    const seen = latestPerTitle.get(row.titleId);
    if (!seen || row.updatedAt > seen) latestPerTitle.set(row.titleId, row.updatedAt);
  }
  const entries: Array<{ title: TitleDocument; resume: ResumePointDto; updatedAt: Date }> = [];
  for (const [titleId, updatedAt] of latestPerTitle) {
    const title = titles.get(titleId);
    if (!title) continue;
    const resume = resumePoint(title, rows);
    if (resume) entries.push({ title, resume, updatedAt });
  }
  return entries.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, limit);
}

/**
 * Reads a profile's progress from Cassandra (one partition; optionally one title inside it).
 * @param profileId - profile
 * @param titleId - only this title (clustering-key prefix), or all titles
 */
export async function readProgress(profileId: string, titleId?: string): Promise<ProgressRow[]> {
  const result = titleId
    ? await cql('SELECT title_id, episode_id, position_sec, duration_sec, completed, updated_at FROM progress_by_profile WHERE profile_id = ? AND title_id = ?', [profileId, titleId])
    : await cql('SELECT title_id, episode_id, position_sec, duration_sec, completed, updated_at FROM progress_by_profile WHERE profile_id = ?', [profileId]);
  return result.rows.map((row) => ({
    titleId: row['title_id'] as string,
    episodeId: (row['episode_id'] as string | null) ?? '',
    positionSec: (row['position_sec'] as number | null) ?? 0,
    durationSec: (row['duration_sec'] as number | null) ?? 0,
    completed: Boolean(row['completed']),
    updatedAt: (row['updated_at'] as Date | null) ?? new Date(0),
  }));
}
