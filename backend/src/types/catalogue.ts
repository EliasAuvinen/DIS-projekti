/**
 * Shape of a MongoDB catalogue document (collection `titles`), matching the validator in
 * infra/mongo/init-replica-set.js.
 */
import type { Country } from '../regions.js';

/** Where the video file of a movie or episode lives in MinIO. */
export interface VideoRef {
  bucket: string;
  key: string;
  /** Real length of the stored file in seconds. */
  durationSec: number;
}

export interface Episode {
  /** e.g. "t-000001-s1e3" */
  episodeId: string;
  episode: number;
  title: string;
  description: string;
  durationMin: number;
  video: VideoRef;
}

export interface Season {
  season: number;
  episodes: Episode[];
}

/** One licensing window: the title may be shown in `country` from `from` until `until` (null = open-ended). */
export interface Availability {
  country: Country;
  from: Date;
  until: Date | null;
}

export interface TitleDocument {
  /** "t-" + 6 digits, e.g. "t-000001" */
  _id: string;
  slug: string;
  title: string;
  type: 'movie' | 'series';
  description: string;
  year: number;
  ageRating: number;
  genres: string[];
  actors: string[];
  directors: string[];
  audioLanguages: string[];
  subtitleLanguages: string[];
  /** Movies only. */
  durationMin?: number;
  /** Movies only. */
  video?: VideoRef;
  /** Series only. */
  seasons?: Season[];
  artwork: { poster: string; backdrop: string };
  availability: Availability[];
  /** 0-100 per country; drives the "Popular in <country>" row. */
  popularity: Partial<Record<Country, number>>;
  status: 'draft' | 'published' | 'withdrawn';
  createdAt: Date;
  updatedAt: Date;
}
