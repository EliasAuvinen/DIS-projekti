/** Formatting helpers and user-facing messages shared by the pages. */
import { ApiRequestError } from './api/errors';
import type { TitleCardDto } from './api/types';

/** Show a movie's length in minutes or a series' season count. */
export function formatLength(title: TitleCardDto): string {
  if (title.type === 'movie') return title.durationMin ? `${title.durationMin} min` : 'Movie';
  if (!title.seasonCount) return 'Series';
  return title.seasonCount === 1 ? '1 season' : `${title.seasonCount} seasons`;
}

/**
 * Seconds as a clock: "20:24" or "1:02:03".
 * @param totalSeconds - duration or position
 */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Share of a movie/episode watched, 0-100, for progress bars.
 * @param positionSec - position
 * @param durationSec - length
 */
export function percentWatched(positionSec: number, durationSec: number): number {
  if (durationSec <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((positionSec / durationSec) * 100)));
}

const FRIENDLY: Record<string, string> = {
  SUBSCRIPTION_INACTIVE: 'Your subscription is not active, so playback is paused. Choose a plan under Account to keep watching.',
  NOT_AVAILABLE_IN_COUNTRY: 'This title is not available in your country right now.',
  KIDS_RESTRICTED: 'This title is not available on a kids profile.',
  TITLE_NOT_FOUND: 'This title does not exist or is not available.',
  REGION_READ_ONLY: 'You can keep watching, but changes can’t be saved right now. Please try again later.',
  PROFILE_REQUIRED: 'Choose a profile first.',
  UNAUTHENTICATED: 'Please sign in again.',
  FORBIDDEN: 'You don’t have permission to do that.',
  HTTP_ERROR: 'Something went wrong. Please try again.',
};

/**
 * @param error - anything thrown by an API call
 * @returns a sentence to show the viewer
 */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return FRIENDLY[error.code] ?? error.message;
  return 'Something went wrong. Please try again.';
}
