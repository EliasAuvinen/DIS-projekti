/**
 * Generates the MongoDB catalogue: a few hand-made "showcase" titles used in the demo video,
 * plus generated movies and series with varied per-country licensing windows.
 * Pure function: no database access, deterministic for a given Random.
 */
import { COUNTRIES, type Country } from '../regions.js';
import type { Availability, Episode, Season, TitleDocument, VideoRef } from '../types/catalogue.js';
import { asciiSlug, DAY_MS, type Random } from './random.js';
import { fakerEN, fakerFI, fakerSV } from '@faker-js/faker';

/** The generated sample videos (see media.ts). Durations are the real file lengths. */
export const VIDEO_CLIPS = {
  episodeShort: { key: 'videos/episode-25min.mp4', durationSec: 25 * 60 },
  episodeLong: { key: 'videos/episode-45min.mp4', durationSec: 45 * 60 },
  movie: { key: 'videos/movie-95min.mp4', durationSec: 95 * 60 },
} as const;

export const GENRES = [
  'Drama', 'Crime', 'Comedy', 'Thriller', 'Documentary', 'Sports', 'Family',
  'Animation', 'Romance', 'Sci-Fi', 'Horror', 'Action', 'History',
] as const;

const ADJECTIVES = ['Silent', 'Frozen', 'Northern', 'Midnight', 'Hidden', 'Last', 'Endless', 'Broken', 'Golden',
  'Distant', 'Wild', 'Quiet', 'Burning', 'Lost', 'Pale', 'Iron', 'Secret', 'Long', 'Cold', 'Bright'];
const NOUNS = ['Harbour', 'Fjord', 'Lake', 'Forest', 'Winter', 'Island', 'Lighthouse', 'Border', 'Summer', 'Storm',
  'Archipelago', 'Valley', 'Ferry', 'Tundra', 'Signal', 'Shore', 'Sauna', 'Mine', 'Bridge', 'Station'];
const PLACES = ['Lapland', 'Gotland', 'Turku', 'Bergen', 'Aarhus', 'Reykjavik', 'Oulu', 'Malmö', 'Tromsø',
  'Kiruna', 'Tampere', 'Uppsala', 'Odense', 'Åland', 'Lofoten', 'Vaasa'];
const TENNIS_TITLES = ['Tennis Kings of the North', 'Match Point Helsinki', 'Clay Court Summer', 'The Tennis Coach',
  'Baseline', 'Tennis Fever', 'Second Serve', 'Tie-Break in Turku', 'Tennis Island', 'Love Forty',
  'Grass Court Dreams', 'The Last Tennis Match', 'Net Rush', 'Tennis Academy', 'Deuce', 'Tennis After Midnight',
  'Junior Tennis Cup', 'Ace of Aarhus', 'Tennis and Saunas', 'Court Seven', 'Tennis Family', 'Rally'];
const LANGUAGES = ['fi', 'sv', 'no', 'da', 'is', 'en'] as const;
const AGE_RATINGS = [0, 7, 12, 16, 18] as const;

/** Probability that a generated title is licensed in each country (FI/SE get the biggest catalogues). */
const LICENCE_PROBABILITY: Record<Country, number> = { FI: 0.78, SE: 0.72, NO: 0.55, DK: 0.5, IS: 0.35 };

/**
 * Formats the catalogue id, e.g. 7 -> "t-000007".
 * @param index - running number
 */
export function titleId(index: number): string {
  return `t-${String(index).padStart(6, '0')}`;
}

/**
 * Generates licensing windows for one title.
 * Mostly current windows; some start in the future ("coming soon") and some have already expired.
 * @param random - generator
 * @param now - reference "today"
 */
function generateAvailability(random: Random, now: Date): Availability[] {
  const windows: Availability[] = [];
  for (const country of COUNTRIES) {
    if (!random.chance(LICENCE_PROBABILITY[country])) continue;
    const kind = random.weighted({ current: 86, future: 6, expired: 8 });
    if (kind === 'current') {
      const from = new Date(now.getTime() - random.int(10, 3 * 365) * DAY_MS);
      const until = random.chance(0.5) ? null : new Date(now.getTime() + random.int(30, 3 * 365) * DAY_MS);
      windows.push({ country, from, until });
    } else if (kind === 'future') {
      windows.push({ country, from: new Date(now.getTime() + random.int(20, 200) * DAY_MS), until: null });
    } else {
      const until = new Date(now.getTime() - random.int(5, 365) * DAY_MS);
      windows.push({ country, from: new Date(until.getTime() - random.int(180, 900) * DAY_MS), until });
    }
  }
  // Every title is licensed somewhere.
  if (windows.length === 0) windows.push({ country: random.pick(COUNTRIES), from: new Date(now.getTime() - 90 * DAY_MS), until: null });
  return windows;
}

/** Popularity 0-100 for countries where the title is licensed. */
function generatePopularity(random: Random, availability: Availability[]): Partial<Record<Country, number>> {
  const popularity: Partial<Record<Country, number>> = {};
  for (const window of availability) popularity[window.country] = Math.round(100 * random.next() ** 1.7);
  return popularity;
}

/** Cast names from Finnish, Swedish and English name lists. */
function generatePeople(random: Random, count: number): string[] {
  const fakers = [fakerFI, fakerSV, fakerEN];
  return Array.from({ length: count }, () => random.pick(fakers).person.fullName());
}

/** Builds the episode list of a series. */
function generateSeasons(random: Random, id: string, seasonCount: number, clip: VideoRef): Season[] {
  return Array.from({ length: seasonCount }, (_, seasonIndex) => {
    const season = seasonIndex + 1;
    const episodeCount = random.int(6, 10);
    const episodes: Episode[] = Array.from({ length: episodeCount }, (_, episodeIndex) => ({
      episodeId: `${id}-s${season}e${episodeIndex + 1}`,
      episode: episodeIndex + 1,
      title: episodeIndex === 0 ? 'Pilot' : `${random.pick(ADJECTIVES)} ${random.pick(NOUNS)}`,
      description: `Season ${season}, episode ${episodeIndex + 1}.`,
      durationMin: Math.round(clip.durationSec / 60),
      video: clip,
    }));
    return { season, episodes };
  });
}

function video(clip: { key: string; durationSec: number }): VideoRef {
  return { bucket: 'media', key: clip.key, durationSec: clip.durationSec };
}

/** Shared fields of every generated document. */
function baseDocument(id: string, title: string, now: Date): Pick<TitleDocument, '_id' | 'slug' | 'title' | 'artwork' | 'status' | 'createdAt' | 'updatedAt'> {
  return {
    _id: id,
    slug: `${asciiSlug(title, '-')}-${id.slice(2)}`,
    title,
    artwork: { poster: `artwork/${id}-poster.svg`, backdrop: `artwork/${id}-backdrop.svg` },
    status: 'published',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Hand-made titles with known properties, used in the demo video:
 * - t-000001 "Silent Harbour": the series from the Fig 4 wireframe (Anna resumes E3 at 20:24)
 * - t-000002/3: tennis titles for the "Tennis" search (Fig 3); t-000003 is "coming soon" in NO
 * - t-000005 "Kaamos": licence in DK has expired; t-000006 is licensed only in IS
 */
function showcaseTitles(now: Date): TitleDocument[] {
  const longAgo = new Date(now.getTime() - 400 * DAY_MS);
  const inTwoYears = new Date(now.getTime() + 730 * DAY_MS);
  const everywhere = (until: Date | null = null): Availability[] => COUNTRIES.map((country) => ({ country, from: longAgo, until }));
  const people = (names: string[]) => names;

  const silentHarbourSeasons: Season[] = [{
    season: 1,
    episodes: ['The Body in the Boathouse', 'Low Tide', 'Ice Road', 'The Ferryman', 'Fog Signal', 'Old Debts', 'Breakwater', 'Last Light']
      .map((title, index) => ({
        episodeId: `t-000001-s1e${index + 1}`,
        episode: index + 1,
        title,
        description: `Season 1, episode ${index + 1}.`,
        durationMin: 45,
        video: video(VIDEO_CLIPS.episodeLong),
      })),
  }];

  return [
    {
      ...baseDocument('t-000001', 'Silent Harbour', now),
      type: 'series', year: 2025, ageRating: 16, genres: ['Crime', 'Drama'],
      description: 'A detective returns to her island home when a body is found in the frozen harbour.',
      actors: people(['Helmi Saarinen', 'Nils Ekdahl', 'Ola Brekke']), directors: ['Kirsi Lehto'],
      audioLanguages: ['fi', 'en'], subtitleLanguages: ['fi', 'sv', 'en'],
      seasons: silentHarbourSeasons,
      availability: [
        { country: 'FI', from: longAgo, until: inTwoYears },
        { country: 'SE', from: longAgo, until: inTwoYears },
        { country: 'NO', from: new Date(now.getTime() + 36 * DAY_MS), until: null },
      ],
      popularity: { FI: 98, SE: 81, NO: 0 },
    },
    {
      ...baseDocument('t-000002', 'Match Point Helsinki', now),
      type: 'movie', year: 2024, ageRating: 7, genres: ['Sports', 'Drama'],
      description: 'A retired tennis player coaches a teenage prodigy towards the Helsinki tennis open.',
      actors: people(['Venla Kauppinen', 'Arto Rinne']), directors: ['Matti Kinnunen'],
      audioLanguages: ['fi', 'en'], subtitleLanguages: ['fi', 'sv', 'en'],
      durationMin: 95, video: video(VIDEO_CLIPS.movie),
      availability: [
        { country: 'FI', from: longAgo, until: null },
        { country: 'SE', from: longAgo, until: null },
        { country: 'DK', from: longAgo, until: null },
      ],
      popularity: { FI: 90, SE: 55, DK: 30 },
    },
    {
      ...baseDocument('t-000003', 'Tennis Kings of the North', now),
      type: 'series', year: 2026, ageRating: 0, genres: ['Sports', 'Documentary'],
      description: 'Documentary series following Nordic tennis players through one season on tour.',
      actors: people(['Narrated by Stina Wallin']), directors: ['Sofie Holm'],
      audioLanguages: ['sv', 'en'], subtitleLanguages: ['fi', 'sv', 'no', 'da', 'en'],
      seasons: generateSeasonsFixed('t-000003', 6, video(VIDEO_CLIPS.episodeShort)),
      availability: [
        { country: 'FI', from: longAgo, until: null },
        { country: 'SE', from: longAgo, until: null },
        { country: 'NO', from: new Date(now.getTime() + 60 * DAY_MS), until: null },
      ],
      popularity: { FI: 70, SE: 88 },
    },
    {
      ...baseDocument('t-000004', 'Northern Lights Express', now),
      type: 'movie', year: 2023, ageRating: 7, genres: ['Comedy', 'Family'],
      description: 'Three strangers share a sleeper train to Lapland on the night before Christmas.',
      actors: people(['Eero Halme', 'Siiri Lahti', 'Gustav Sandell']), directors: ['Hanna Berg'],
      audioLanguages: ['fi', 'sv', 'en'], subtitleLanguages: ['fi', 'sv', 'no', 'da', 'is', 'en'],
      durationMin: 95, video: video(VIDEO_CLIPS.movie),
      availability: everywhere(),
      popularity: { FI: 85, SE: 80, NO: 75, DK: 70, IS: 90 },
    },
    {
      ...baseDocument('t-000005', 'Kaamos', now),
      type: 'series', year: 2022, ageRating: 16, genres: ['Thriller'],
      description: 'During the polar night a missing-person case divides a small Lapland village.',
      actors: people(['Noora Kivelä', 'Raimo Ahonen']), directors: ['Antti Vuorela'],
      audioLanguages: ['fi'], subtitleLanguages: ['fi', 'sv', 'da', 'en'],
      seasons: generateSeasonsFixed('t-000005', 8, video(VIDEO_CLIPS.episodeLong), 2),
      availability: [
        { country: 'FI', from: longAgo, until: null },
        { country: 'SE', from: longAgo, until: null },
        { country: 'DK', from: new Date(now.getTime() - 800 * DAY_MS), until: new Date(now.getTime() - 30 * DAY_MS) },
      ],
      popularity: { FI: 77, SE: 60, DK: 0 },
    },
    {
      ...baseDocument('t-000006', 'Geysir', now),
      type: 'movie', year: 2021, ageRating: 12, genres: ['Drama'],
      description: 'Two brothers inherit a failing guesthouse next to a geyser field.',
      actors: people(['Einar Gunnarsson', 'Katla Þórsdóttir']), directors: ['Ragnar Helgason'],
      audioLanguages: ['is', 'en'], subtitleLanguages: ['is', 'en'],
      durationMin: 95, video: video(VIDEO_CLIPS.movie),
      availability: [{ country: 'IS', from: longAgo, until: null }],
      popularity: { IS: 95 },
    },
    {
      ...baseDocument('t-000007', 'Ice Kingdom', now),
      type: 'movie', year: 2025, ageRating: 0, genres: ['Animation', 'Family'],
      description: 'A young reindeer sets out to bring the sun back to the north.',
      actors: people(['Voice cast']), directors: ['Liisa Aho'],
      audioLanguages: ['fi', 'sv', 'no', 'da', 'is', 'en'], subtitleLanguages: ['fi', 'sv', 'no', 'da', 'is', 'en'],
      durationMin: 95, video: video(VIDEO_CLIPS.movie),
      availability: everywhere(),
      popularity: { FI: 72, SE: 74, NO: 70, DK: 66, IS: 60 },
    },
  ];
}

/** Like generateSeasons but without randomness, for showcase titles. */
function generateSeasonsFixed(id: string, episodesPerSeason: number, clip: VideoRef, seasonCount = 1): Season[] {
  return Array.from({ length: seasonCount }, (_, seasonIndex) => ({
    season: seasonIndex + 1,
    episodes: Array.from({ length: episodesPerSeason }, (_, episodeIndex) => ({
      episodeId: `${id}-s${seasonIndex + 1}e${episodeIndex + 1}`,
      episode: episodeIndex + 1,
      title: `Episode ${episodeIndex + 1}`,
      description: `Season ${seasonIndex + 1}, episode ${episodeIndex + 1}.`,
      durationMin: Math.round(clip.durationSec / 60),
      video: clip,
    })),
  }));
}

export interface CatalogueOptions {
  movies: number;
  series: number;
  now: Date;
}

/**
 * Generates the whole catalogue.
 * @param random - deterministic generator
 * @param options - number of generated movies and series, and "today"
 * @returns showcase titles followed by generated titles, ids t-000001 upwards
 */
export function generateCatalogue(random: Random, options: CatalogueOptions): TitleDocument[] {
  const { now } = options;
  const titles = showcaseTitles(now);
  const usedNames = new Set(titles.map((title) => title.title));
  const tennisNames = TENNIS_TITLES.filter((name) => !usedNames.has(name));

  const uniqueName = (candidate: string): string => {
    let name = candidate;
    for (let sequel = 2; usedNames.has(name); sequel++) name = `${candidate} ${sequel}`;
    usedNames.add(name);
    return name;
  };

  const total = options.movies + options.series;
  for (let i = 0; i < total; i++) {
    const id = titleId(titles.length + 1);
    const type: TitleDocument['type'] = i < options.movies ? 'movie' : 'series';
    const isTennis = i % 18 === 0 && tennisNames.length > 0;
    const name = uniqueName(
      isTennis
        ? tennisNames.shift()!
        : random.pick([
            () => `${random.pick(ADJECTIVES)} ${random.pick(NOUNS)}`,
            () => `The ${random.pick(NOUNS)} of ${random.pick(PLACES)}`,
            () => `${random.pick(PLACES)} ${random.pick(NOUNS)}`,
          ])(),
    );
    const genres = isTennis ? ['Sports', random.pick(['Drama', 'Documentary', 'Comedy'])] : random.sample(GENRES, random.int(1, 3));
    const originalLanguage = random.pick(LANGUAGES);
    const availability = generateAvailability(random, now);
    const description = isTennis
      ? `A ${genres[1]!.toLowerCase()} about tennis, rivalry and long Nordic summers.`
      : `A ${genres.map((genre) => genre.toLowerCase()).join(' and ')} ${type === 'movie' ? 'film' : 'series'} set in ${random.pick(PLACES)}.`;

    const document: TitleDocument = {
      ...baseDocument(id, name, now),
      type,
      description,
      year: random.int(1995, 2026),
      ageRating: random.pick(AGE_RATINGS),
      genres,
      actors: generatePeople(random, random.int(2, 5)),
      directors: generatePeople(random, random.int(1, 2)),
      audioLanguages: [...new Set([originalLanguage, 'en'])],
      subtitleLanguages: random.sample(LANGUAGES, random.int(2, 6)),
      availability,
      popularity: generatePopularity(random, availability),
      status: random.chance(0.02) ? 'draft' : 'published',
    };
    if (type === 'movie') {
      document.durationMin = VIDEO_CLIPS.movie.durationSec / 60;
      document.video = video(VIDEO_CLIPS.movie);
    } else {
      const clip = video(random.chance(0.5) ? VIDEO_CLIPS.episodeLong : VIDEO_CLIPS.episodeShort);
      document.seasons = generateSeasons(random, id, random.int(1, 3), clip);
    }
    titles.push(document);
  }
  return titles;
}

/**
 * Is the title licensed in `country` at `date`?
 * Same rule the API uses (only published titles, inside an availability window).
 * @param title - catalogue document
 * @param country - viewer's country
 * @param date - moment to check
 */
export function isAvailable(title: TitleDocument, country: Country, date: Date): boolean {
  return title.status === 'published' && title.availability.some(
    (window) => window.country === country && window.from <= date && (window.until === null || window.until >= date),
  );
}
