/**
 * Request/response types of the HTTP API, shared with the frontend.
 *
 * SOURCE OF TRUTH. The frontend has a byte-for-byte copy in frontend/src/api/types.ts
 * (`npm run sync-types` in frontend/ copies it; a backend test fails if the copy differs).
 * Keep this file self-contained: no imports, so the copy compiles without backend packages.
 * Dates are ISO-8601 strings in JSON.
 */

export type Role = 'account_owner' | 'profile_user' | 'content_manager' | 'support_agent';
export type Country = 'FI' | 'SE' | 'NO' | 'DK' | 'IS';
export type Region = 'fi' | 'se';

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

export interface ProfileDto {
  id: string;
  name: string;
  avatar: string;
  displayLanguage: string;
  subtitleLanguage: string | null;
  isKids: boolean;
}

/** GET /api/profiles */
export interface ProfilesResponse {
  profiles: ProfileDto[];
  maxProfiles: number;
}

/** POST /api/profiles and PATCH /api/profiles/:id (PATCH: every field optional). */
export interface ProfileInputDto {
  name: string;
  avatar?: string;
  displayLanguage?: string;
  subtitleLanguage?: string | null;
  isKids?: boolean;
}

/** DELETE /api/profiles/:id */
export interface DeleteProfileResponse {
  deleted: true;
  /** false if the profile was removed but its Cassandra history could not be deleted (logged). */
  viewingDataDeleted: boolean;
}

export interface SubscriptionSummaryDto {
  version: number;
  planId: string;
  planName: string;
  status: 'active' | 'past_due' | 'cancelled' | 'expired';
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
}

export type Plan = {
  id: string;
  name: string;
  priceCents: number;
  maxStreams: number;
  quality: string;
};

export type PaymentMethod = {
  brand: string;
  last4: string;
};

export interface SubscriptionResponse {
  subscription: SubscriptionSummaryDto | null;
  plans: Plan[];
  paymentMethod: PaymentMethod | null;
  invoices: {
    id: string;
    issuedAt: string;
    plan: string;
    amountCents: number;
    status: string;
  }[];
}

export interface ClusterNode {
  name: string;
  up: boolean;
  detail: string;
}

export interface ClusterResponse {
  checkedAt: string;
  nodes: ClusterNode[];
}

/** GET /api/me */
export interface MeResponse {
  account: {
    id: string;
    email: string;
    fullName: string;
    homeCountry: Country;
    region: Region;
    /** true if this request created the account (first login after registration). */
    createdNow: boolean;
  };
  roles: Role[];
  /** Country whose catalogue the user currently sees (home country or demo switcher). */
  catalogueCountry: Country;
  profiles: ProfileDto[];
  subscription: SubscriptionSummaryDto | null;
  demoFeatures: boolean;
}

/**
 * Per-profile endpoints (rows, titles, playback, history, watch list) need the profile that is
 * watching in this header. The backend checks that the profile belongs to the signed-in account.
 */
export const PROFILE_HEADER = 'X-Profile-Id';

export type TitleType = 'movie' | 'series';

/** A title as shown on a poster card. */
export interface TitleCardDto {
  id: string;
  title: string;
  type: TitleType;
  year: number;
  genres: string[];
  ageRating: number;
  /** Movies only. */
  durationMin: number | null;
  /** Series only. */
  seasonCount: number | null;
  /** Presigned, expiring MinIO URL; null if no MinIO site is reachable. */
  posterUrl: string | null;
}

/** GET /api/catalogue?q=&type=&genre=&year=&lang=&limit=&offset= */
export interface CatalogueResponse {
  /** Country whose licences were applied. */
  country: Country;
  /** Titles matching the search and filters. */
  total: number;
  /** All titles licensed in `country` today ("N titles available in <country>"). */
  availableInCountry: number;
  items: TitleCardDto[];
  /** Values for the filter chips, taken from the titles licensed in `country`. */
  filters: { genres: string[]; years: number[]; audioLanguages: string[] };
}

export interface ProgressDto {
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: string;
}

/** Where "Resume" / "Continue watching" starts. */
export interface ResumePointDto {
  /** '' for movies. */
  episodeId: string;
  /** e.g. "S1 E3", '' for movies. */
  label: string;
  positionSec: number;
  durationSec: number;
}

export interface ContinueWatchingItemDto {
  title: TitleCardDto;
  resume: ResumePointDto;
  updatedAt: string;
}

/** GET /api/catalogue/rows */
export interface CatalogueRowsResponse {
  country: Country;
  continueWatching: ContinueWatchingItemDto[];
  popular: TitleCardDto[];
}

export interface EpisodeDto {
  episodeId: string;
  season: number;
  episode: number;
  title: string;
  description: string;
  durationMin: number;
  progress: ProgressDto | null;
}

/** GET /api/titles/:id */
export interface TitleDetailsDto extends TitleCardDto {
  description: string;
  actors: string[];
  directors: string[];
  audioLanguages: string[];
  subtitleLanguages: string[];
  backdropUrl: string | null;
  seasons: Array<{ season: number; episodes: EpisodeDto[] }>;
  /** Movies only. */
  progress: ProgressDto | null;
  /** null = start from the beginning. */
  resume: ResumePointDto | null;
  inMyList: boolean;
  /** Licence in the viewer's country right now. */
  licence: { country: Country; licensedNow: boolean; from: string | null; until: string | null };
}

/** POST /api/playback/:titleId/start (body optional). */
export interface PlaybackStartRequest {
  /** Series: which episode; default = the resume point. */
  episodeId?: string;
  /** Ignore the saved position. */
  fromStart?: boolean;
}

/**
 * POST /api/playback/:titleId/start. Refusals: 403 SUBSCRIPTION_INACTIVE,
 * 451 NOT_AVAILABLE_IN_COUNTRY, 403 KIDS_RESTRICTED.
 */
export interface PlaybackStartResponse {
  titleId: string;
  title: string;
  episodeId: string;
  label: string;
  /** Presigned MinIO URL, valid until `expiresAt`. */
  videoUrl: string;
  expiresAt: string;
  /** MinIO site that signed the URL (minio-a, or minio-b after failover). */
  servedBy: string;
  positionSec: number;
  durationSec: number;
  nextEpisodeId: string | null;
}

/** PUT /api/playback/progress, sent by the player every 10 s, on pause and on page close. */
export interface ProgressRequest {
  titleId: string;
  /** '' for movies. */
  episodeId: string;
  positionSec: number;
  durationSec: number;
  device?: string;
}

export interface ProgressResponse {
  saved: true;
  completed: boolean;
  /** false if the account has not consented to watch-history storage (progress is still saved). */
  historyRecorded: boolean;
}

export interface HistoryEntryDto {
  watchedAt: string;
  titleId: string;
  /** null if the title was removed from the catalogue. */
  title: string | null;
  episodeId: string;
  label: string;
  positionSec: number;
  durationSec: number;
  device: string;
  country: string;
}

/** GET /api/history?month=YYYY-MM (reads exactly one Cassandra partition). */
export interface HistoryResponse {
  month: string;
  /** The Cassandra partition key that was read, for the demo. */
  partition: { profileId: string; month: string };
  entries: HistoryEntryDto[];
}

export interface WatchlistItemDto {
  title: TitleCardDto;
  addedAt: string;
  /** false: on the list, but not licensed in the viewer's country today. */
  licensedNow: boolean;
}

/** GET /api/watchlist */
export interface WatchlistResponse {
  items: WatchlistItemDto[];
}
