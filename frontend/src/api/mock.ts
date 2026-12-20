/** Local sample data for dev:mock. Only billing survives a refresh. */
import type { CatalogueQuery } from './client';
import { ApiRequestError } from './errors';
import type {
  CatalogueResponse, CatalogueRowsResponse, ClusterResponse, Country, DeleteProfileResponse, EpisodeDto,
  HistoryResponse, MeResponse, PaymentMethod, SubscriptionResponse,
  PlaybackStartRequest, PlaybackStartResponse, ProfileDto, ProfileInputDto, ProfilesResponse, ProgressDto,
  ProgressRequest, ProgressResponse, ResumePointDto, TitleCardDto, TitleDetailsDto, WatchlistResponse,
} from './types';

const MAX_PROFILES = 3;
let profiles: ProfileDto[] = [
  { id: '00000000-0000-4000-8000-00000000a001', name: 'Anna', avatar: 'avatar-1', displayLanguage: 'fi', subtitleLanguage: 'fi', isKids: false },
  { id: '00000000-0000-4000-8000-00000000a002', name: 'Mikko', avatar: 'avatar-2', displayLanguage: 'fi', subtitleLanguage: 'fi', isKids: false },
  { id: '00000000-0000-4000-8000-00000000a003', name: 'Jorma', avatar: 'avatar-3', displayLanguage: 'fi', subtitleLanguage: null, isKids: false },
];

/** Waits a little, like a network call would. */
const delay = () => new Promise((resolve) => setTimeout(resolve, 120));

/** Throws 409 PROFILE_NAME_TAKEN if another profile already has `name`. */
function assertUniqueName(name: string, exceptId?: string): void {
  if (profiles.some((p) => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase())) {
    throw new ApiRequestError(409, 'PROFILE_NAME_TAKEN', 'This account already has a profile with that name');
  }
}

interface MockTitle {
  card: TitleCardDto;
  description: string;
  audio: string[];
  countries: Country[];
  popularity: number;
  /** Series: number of episodes per season (45 min each). */
  seasons?: number[];
}

/** Builds a poster card; series get their season count from `seasons`. */
function card(id: number, title: string, type: 'movie' | 'series', year: number, genres: string[], ageRating: number, seasons?: number[]): TitleCardDto {
  return {
    id: `t-${String(id).padStart(6, '0')}`, title, type, year, genres, ageRating,
    durationMin: type === 'movie' ? 95 : null, seasonCount: seasons ? seasons.length : null, posterUrl: null,
  };
}

const MOCK_ACTORS = ['Aino Mäkelä', 'Einar Gunnarsson'];
const MOCK_DIRECTORS = ['Antti Vuorela'];

const MOCK_TITLES: MockTitle[] = [
  {
    card: card(1, 'Silent Harbour', 'series', 2025, ['Crime', 'Drama'], 16, [6]),
    description: 'A detective returns to her island hometown.',
    audio: ['fi', 'en'], countries: ['FI', 'SE'], popularity: 98, seasons: [6],
  },
  {
    card: card(2, 'Match Point Helsinki', 'movie', 2024, ['Sports', 'Drama'], 7),
    description: 'A junior tennis player chases one last title.',
    audio: ['fi', 'en'], countries: ['FI', 'SE', 'DK'], popularity: 80,
  },
  {
    card: card(3, 'Tennis Kings of the North', 'series', 2026, ['Sports', 'Documentary'], 0, [8]),
    description: 'Nordic tennis legends, one match at a time.',
    audio: ['sv', 'en'], countries: ['FI', 'SE', 'DK'], popularity: 75, seasons: [8],
  },
  {
    card: card(4, 'Northern Lights Express', 'movie', 2023, ['Comedy', 'Family'], 7),
    description: 'A night train, a lost reindeer and a family holiday.',
    audio: ['fi', 'sv', 'en'], countries: ['FI', 'SE', 'NO', 'DK', 'IS'], popularity: 92,
  },
  {
    card: card(5, 'Kaamos', 'movie', 2022, ['Thriller'], 16),
    description: 'Polar night in Lapland hides a secret.',
    audio: ['fi'], countries: ['FI', 'SE'], popularity: 70,
  },
  {
    card: card(6, 'Geysir', 'series', 2024, ['Drama'], 12, [5]),
    description: 'A family hotel by the hot springs.',
    audio: ['is', 'en'], countries: ['IS'], popularity: 60, seasons: [5],
  },
  {
    card: card(7, 'Fjord Patrol', 'series', 2021, ['Action', 'Drama'], 12, [6, 6]),
    description: 'Coast guard rescues along the fjords.',
    audio: ['no', 'en'], countries: ['NO', 'DK', 'SE'], popularity: 65, seasons: [6, 6],
  },
  {
    card: card(8, 'Midsummer Mix-up', 'movie', 2020, ['Comedy', 'Romance'], 7),
    description: 'Two weddings booked at the same summer cottage.',
    audio: ['sv'], countries: ['SE', 'FI', 'NO'], popularity: 55,
  },
  {
    card: card(9, 'The Last Ferry', 'movie', 2025, ['Drama'], 12),
    description: 'Strangers stuck on the archipelago ferry.',
    audio: ['fi', 'sv'], countries: ['FI', 'SE'], popularity: 58,
  },
  {
    card: card(10, 'Forest Friends', 'series', 2019, ['Kids', 'Animation'], 0, [10]),
    description: 'Forest friends solve small mysteries.',
    audio: ['fi', 'sv', 'en'], countries: ['FI', 'SE', 'NO', 'DK', 'IS'], popularity: 50, seasons: [10],
  },
  {
    card: card(11, 'Copenhagen Code', 'series', 2023, ['Crime', 'Thriller'], 16, [8]),
    description: 'A hacker helps the police against her will.',
    audio: ['da', 'en'], countries: ['DK', 'SE', 'NO'], popularity: 72, seasons: [8],
  },
  {
    card: card(12, 'Ice Road North', 'movie', 2021, ['Action'], 12),
    description: 'Truckers race the spring thaw.',
    audio: ['en', 'fi'], countries: ['FI', 'SE', 'NO', 'DK', 'IS'], popularity: 62,
  },
];

const EPISODE_SEC = 45 * 60;
const MOVIE_SEC = 95 * 60;
const KIDS_MAX_AGE = 7;
const find = (id: string) => MOCK_TITLES.find((title) => title.card.id === id);

type ProgressEntry = ProgressDto & { titleId: string; episodeId: string };
const progress = new Map<string, ProgressEntry>(); // key: profile|title|episode
const watchlist = new Map<string, Array<{ titleId: string; addedAt: string }>>();
const history: Array<{ profileId: string; watchedAt: string; titleId: string; episodeId: string; positionSec: number; durationSec: number }> = [];

/** Records a progress row (and a history entry), like the backend does in Cassandra. */
function recordProgress(profileId: string, titleId: string, episodeId: string, positionSec: number, durationSec: number, at = new Date()): ProgressEntry {
  const row = { titleId, episodeId, positionSec, durationSec, completed: positionSec >= durationSec - 60, updatedAt: at.toISOString() };
  progress.set(`${profileId}|${titleId}|${episodeId}`, row);
  history.push({ profileId, watchedAt: at.toISOString(), titleId, episodeId, positionSec, durationSec });
  return row;
}

// Anna: Silent Harbour E1, E2 finished, E3 at 20:24; Northern Lights Express half watched; one title on My list.
const anna = profiles[0]!.id;
recordProgress(anna, 't-000001', 't-000001-s1e1', EPISODE_SEC, EPISODE_SEC, new Date('2026-12-05T19:00:00Z'));
recordProgress(anna, 't-000001', 't-000001-s1e2', EPISODE_SEC, EPISODE_SEC, new Date('2026-12-06T19:00:00Z'));
recordProgress(anna, 't-000001', 't-000001-s1e3', 1224, EPISODE_SEC, new Date('2026-12-07T19:00:00Z'));
recordProgress(anna, 't-000004', '', 3100, MOVIE_SEC, new Date('2026-12-08T19:00:00Z'));
watchlist.set(anna, [{ titleId: 't-000005', addedAt: '2026-11-20T18:00:00Z' }]);

let currentCountry: Country = 'FI';
let currentProfile: string | null = null;

/**
 * The mock reads the same values the real API gets from the headers.
 * @param country - demo country, null = home country (FI)
 * @param profileId - watching profile
 */
export function setMockContext(country: Country | null, profileId: string | null): void {
  currentCountry = country ?? 'FI';
  currentProfile = profileId;
}

/** @returns the watching profile, or a 400 like the backend */
function watching(): ProfileDto {
  const profile = profiles.find((p) => p.id === currentProfile);
  if (!profile) throw new ApiRequestError(400, 'PROFILE_REQUIRED', 'Choose a profile first (X-Profile-Id header)');
  return profile;
}

/** Licensed in the current country (and allowed for kids profiles). */
const visible = (title: MockTitle, kids: boolean) => title.countries.includes(currentCountry) && (!kids || title.card.ageRating <= KIDS_MAX_AGE);

/** "S1 E3" for "t-000001-s1e3", '' for movies. */
function labelOf(episodeId: string): string {
  const match = /-s(\d+)e(\d+)$/.exec(episodeId);
  return match ? `S${match[1]} E${match[2]}` : '';
}

/** Episodes of a mock series in viewing order. */
function episodes(title: MockTitle): Array<{ episodeId: string; season: number; episode: number }> {
  return (title.seasons ?? []).flatMap((count, seasonIndex) => Array.from({ length: count }, (_, index) => ({
    episodeId: `${title.card.id}-s${seasonIndex + 1}e${index + 1}`, season: seasonIndex + 1, episode: index + 1,
  })));
}

/** Same resume rule as the backend (services/progress.ts). */
function resume(title: MockTitle, profileId: string): ResumePointDto | null {
  const rows = [...progress.entries()]
    .filter(([key, row]) => key.startsWith(`${profileId}|`) && row.titleId === title.card.id)
    .map(([, row]) => row);
  const latest = rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!latest) return null;
  if (title.card.type === 'movie') {
    return latest.completed ? null : { episodeId: '', label: '', positionSec: latest.positionSec, durationSec: MOVIE_SEC };
  }
  const list = episodes(title);
  const index = list.findIndex((item) => item.episodeId === latest.episodeId);
  if (!latest.completed) return { episodeId: latest.episodeId, label: labelOf(latest.episodeId), positionSec: latest.positionSec, durationSec: EPISODE_SEC };
  const next = list[index + 1];
  return next ? { episodeId: next.episodeId, label: labelOf(next.episodeId), positionSec: 0, durationSec: EPISODE_SEC } : null;
}

const billingKey = 'nordflix.mockBilling';

function initialBilling(): SubscriptionResponse {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const standard = { id: 'standard', name: 'Standard', priceCents: 1299, maxStreams: 2, quality: 'Full HD 1080p' };
  return {
    plans: [
      { id: 'basic', name: 'Basic', priceCents: 799, maxStreams: 1, quality: 'HD 720p' },
      standard,
      { id: 'premium', name: 'Premium', priceCents: 1799, maxStreams: 4, quality: '4K Ultra HD' },
    ],
    subscription: {
      planId: standard.id, planName: standard.name, status: 'active', version: 1,
      currentPeriodEnd: nextMonth.toISOString(), cancelAtPeriodEnd: false,
    },
    paymentMethod: { brand: 'Visa', last4: '4242' },
    invoices: [{ id: '1', issuedAt: now.toISOString(), plan: standard.name, amountCents: standard.priceCents, status: 'paid' }],
  };
}

// Read again on each change in case the other tab saved a new plan.
function readBilling(version?: number): SubscriptionResponse {
  const saved = localStorage.getItem(billingKey);
  const data: SubscriptionResponse = saved ? JSON.parse(saved) : initialBilling();
  if (version !== undefined && data.subscription?.version !== version) {
    throw new ApiRequestError(409, 'SUBSCRIPTION_CHANGED', 'Your subscription was changed on another device.');
  }
  return data;
}

function saveBilling(data: SubscriptionResponse) {
  localStorage.setItem(billingKey, JSON.stringify(data));
}

export const mockApi = {
  async subscription() {
    return readBilling();
  },
  async changePlan(planId: string, version: number) {
    const data = readBilling(version);
    const plan = data.plans.find((p) => p.id === planId);
    if (!plan) throw new ApiRequestError(400, 'INVALID_PLAN', 'Choose a plan.');

    const end = new Date();
    end.setMonth(end.getMonth() + 1);
    data.subscription = {
      planId, planName: plan.name, status: 'active', version: version + 1,
      currentPeriodEnd: end.toISOString(), cancelAtPeriodEnd: false,
    };
    data.invoices.unshift({
      id: crypto.randomUUID(), issuedAt: new Date().toISOString(),
      plan: plan.name, amountCents: plan.priceCents, status: 'paid',
    });
    saveBilling(data);
  },
  async cancelPlan(version: number, cancel: boolean) {
    const data = readBilling(version);
    const sub = data.subscription!;
    sub.cancelAtPeriodEnd = cancel;
    sub.version++;
    saveBilling(data);
  },
  async changeCard(card: PaymentMethod) {
    const data = readBilling();
    data.paymentMethod = card;
    saveBilling(data);
  },
  async cluster(): Promise<ClusterResponse> {
    return {
      checkedAt: new Date().toISOString(),
      nodes: [
        { name: 'pg-fi-primary', up: true, detail: 'streaming sync · 0 bytes lag · 1,004 accounts' },
        { name: 'pg-fi-standby', up: true, detail: 'Read-only standby · 1,004 accounts' },
        { name: 'pg-se-primary', up: true, detail: 'streaming sync · 0 bytes lag · 1,004 accounts' },
        { name: 'pg-se-standby', up: true, detail: 'Read-only standby · 1,004 accounts' },
        { name: 'mongo-1', up: true, detail: 'PRIMARY' },
        { name: 'mongo-2', up: true, detail: 'SECONDARY' },
        { name: 'mongo-3', up: true, detail: 'SECONDARY' },
        { name: 'cassandra-1', up: true, detail: 'Cassandra · dc_nordic' },
        { name: 'cassandra-2', up: true, detail: 'Cassandra · dc_nordic' },
        { name: 'minio-a', up: true, detail: 'Sample episode present' },
        { name: 'minio-b', up: true, detail: 'Sample episode present' },
      ],
    };
  },
  async me(): Promise<MeResponse> {
    await delay();
    return {
      account: { id: 'mock-account', email: 'anna.virtanen@example.com', fullName: 'Anna Virtanen', homeCountry: 'FI', region: 'fi', createdNow: false },
      roles: ['account_owner', 'profile_user'],
      catalogueCountry: currentCountry,
      profiles: [...profiles],
      subscription: readBilling().subscription,
      demoFeatures: true,
    };
  },
  async listProfiles(): Promise<ProfilesResponse> {
    await delay();
    return { profiles: [...profiles], maxProfiles: MAX_PROFILES };
  },
  async createProfile(input: ProfileInputDto): Promise<ProfileDto> {
    await delay();
    if (profiles.length >= MAX_PROFILES) throw new ApiRequestError(409, 'PROFILE_LIMIT', `An account can have at most ${MAX_PROFILES} profiles`);
    assertUniqueName(input.name);
    const profile: ProfileDto = {
      id: crypto.randomUUID(), name: input.name, avatar: input.avatar ?? 'avatar-1',
      displayLanguage: input.displayLanguage ?? 'en', subtitleLanguage: input.subtitleLanguage ?? null, isKids: input.isKids ?? false,
    };
    profiles = [...profiles, profile];
    return profile;
  },
  async updateProfile(id: string, changes: Partial<ProfileInputDto>): Promise<ProfileDto> {
    await delay();
    const current = profiles.find((p) => p.id === id);
    if (!current) throw new ApiRequestError(404, 'PROFILE_NOT_FOUND', 'Profile not found');
    if (changes.name) assertUniqueName(changes.name, id);
    const updated: ProfileDto = {
      ...current,
      ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
    } as ProfileDto;
    profiles = profiles.map((p) => (p.id === id ? updated : p));
    return updated;
  },
  async deleteProfile(id: string): Promise<DeleteProfileResponse> {
    await delay();
    if (!profiles.some((p) => p.id === id)) throw new ApiRequestError(404, 'PROFILE_NOT_FOUND', 'Profile not found');
    if (profiles.length <= 1) throw new ApiRequestError(409, 'LAST_PROFILE', 'An account needs at least one profile');
    profiles = profiles.filter((p) => p.id !== id);
    return { deleted: true, viewingDataDeleted: true };
  },

  async searchCatalogue(query: CatalogueQuery): Promise<CatalogueResponse> {
    await delay();
    const profile = watching();
    const licensed = MOCK_TITLES.filter((title) => visible(title, profile.isKids));
    const q = query.q?.trim().toLowerCase();
    const matchesActor = q && MOCK_ACTORS.some((actor) => actor.toLowerCase().includes(q));
    const matches = licensed
      .filter((title) => !q || matchesActor || title.card.title.toLowerCase().includes(q))
      .filter((title) => !query.type || title.card.type === query.type)
      .filter((title) => !query.genre || title.card.genres.includes(query.genre))
      .filter((title) => !query.year || title.card.year === query.year)
      .filter((title) => !query.lang || title.audio.includes(query.lang))
      .sort((a, b) => b.popularity - a.popularity);
    const offset = query.offset ?? 0;
    return {
      country: currentCountry,
      total: matches.length,
      availableInCountry: licensed.length,
      items: matches.slice(offset, offset + (query.limit ?? 40)).map((title) => title.card),
      filters: {
        genres: [...new Set(licensed.flatMap((title) => title.card.genres))].sort(),
        years: [...new Set(licensed.map((title) => title.card.year))].sort((a, b) => b - a),
        audioLanguages: [...new Set(licensed.flatMap((title) => title.audio))].sort(),
      },
    };
  },
  async catalogueRows(): Promise<CatalogueRowsResponse> {
    await delay();
    const profile = watching();
    const latest = new Map<string, string>();
    for (const [key, row] of progress) {
      if (key.startsWith(`${profile.id}|`) && (latest.get(row.titleId) ?? '') < row.updatedAt) latest.set(row.titleId, row.updatedAt);
    }
    const continueWatching = [...latest.entries()]
      .sort((a, b) => b[1].localeCompare(a[1]))
      .flatMap(([titleId, updatedAt]) => {
        const title = find(titleId);
        const point = title && visible(title, profile.isKids) ? resume(title, profile.id) : null;
        return title && point ? [{ title: title.card, resume: point, updatedAt }] : [];
      });
    const popular = MOCK_TITLES.filter((title) => visible(title, profile.isKids))
      .sort((a, b) => b.popularity - a.popularity).slice(0, 12).map((title) => title.card);
    return { country: currentCountry, continueWatching, popular };
  },
  async title(id: string): Promise<TitleDetailsDto> {
    await delay();
    const profile = watching();
    const title = find(id);
    if (!title || (profile.isKids && title.card.ageRating > KIDS_MAX_AGE)) throw new ApiRequestError(404, 'TITLE_NOT_FOUND', 'Title not found');
    const rowFor = (episodeId: string): ProgressDto | null => {
      const row = progress.get(`${profile.id}|${id}|${episodeId}`);
      return row ? { positionSec: row.positionSec, durationSec: row.durationSec, completed: row.completed, updatedAt: row.updatedAt } : null;
    };
    const list = episodes(title);
    const seasons = (title.seasons ?? []).map((_, index) => ({
      season: index + 1,
      episodes: list.filter((item) => item.season === index + 1).map((item): EpisodeDto => ({
        episodeId: item.episodeId, season: item.season, episode: item.episode, title: `Episode ${item.episode}`,
        description: '', durationMin: 45, progress: rowFor(item.episodeId),
      })),
    }));
    const licensedNow = title.countries.includes(currentCountry);
    return {
      ...title.card,
      description: title.description, actors: MOCK_ACTORS, directors: MOCK_DIRECTORS,
      audioLanguages: title.audio, subtitleLanguages: ['fi', 'sv', 'en'], backdropUrl: null, seasons,
      progress: title.card.type === 'movie' ? rowFor('') : null,
      resume: resume(title, profile.id),
      inMyList: (watchlist.get(profile.id) ?? []).some((item) => item.titleId === id),
      licence: { country: currentCountry, licensedNow, from: licensedNow ? '2026-01-01T00:00:00Z' : null, until: null },
    };
  },
  async startPlayback(titleId: string, body: PlaybackStartRequest = {}): Promise<PlaybackStartResponse> {
    await delay();
    const profile = watching();
    const title = find(titleId);
    if (!title) throw new ApiRequestError(404, 'TITLE_NOT_FOUND', 'Title not found');
    if (!title.countries.includes(currentCountry)) throw new ApiRequestError(451, 'NOT_AVAILABLE_IN_COUNTRY', 'This title is not available in your country right now.');
    if (profile.isKids && title.card.ageRating > KIDS_MAX_AGE) throw new ApiRequestError(403, 'KIDS_RESTRICTED', 'This title is not available on a kids profile.');
    const list = episodes(title);
    const episodeId = body.episodeId ?? resume(title, profile.id)?.episodeId ?? list[0]?.episodeId ?? '';
    const index = list.findIndex((item) => item.episodeId === episodeId);
    const saved = progress.get(`${profile.id}|${titleId}|${episodeId}`);
    return {
      titleId, title: title.card.title, episodeId,
      label: labelOf(episodeId),
      videoUrl: '', expiresAt: new Date(Date.now() + 600_000).toISOString(), servedBy: 'mock',
      positionSec: body.fromStart || !saved || saved.completed ? 0 : saved.positionSec,
      durationSec: title.card.type === 'movie' ? MOVIE_SEC : EPISODE_SEC,
      nextEpisodeId: list[index + 1]?.episodeId ?? null,
    };
  },
  async saveProgress(body: ProgressRequest): Promise<ProgressResponse> {
    const profile = watching();
    const row = recordProgress(profile.id, body.titleId, body.episodeId, Math.round(body.positionSec), body.durationSec);
    return { saved: true, completed: row.completed, historyRecorded: true };
  },
  async history(month: string): Promise<HistoryResponse> {
    await delay();
    const profile = watching();
    const entries = history
      .filter((entry) => entry.profileId === profile.id && entry.watchedAt.startsWith(month))
      .sort((a, b) => b.watchedAt.localeCompare(a.watchedAt))
      .map((entry) => ({ ...entry, title: find(entry.titleId)?.card.title ?? null, label: labelOf(entry.episodeId), device: 'web', country: currentCountry }));
    return { month, partition: { profileId: profile.id, month }, entries };
  },
  async watchlist(): Promise<WatchlistResponse> {
    await delay();
    const profile = watching();
    return {
      items: (watchlist.get(profile.id) ?? []).flatMap((item) => {
        const title = find(item.titleId);
        return title ? [{ title: title.card, addedAt: item.addedAt, licensedNow: title.countries.includes(currentCountry) }] : [];
      }),
    };
  },
  async addToWatchlist(titleId: string): Promise<void> {
    await delay();
    const profile = watching();
    const list = watchlist.get(profile.id) ?? [];
    if (!list.some((item) => item.titleId === titleId)) list.unshift({ titleId, addedAt: new Date().toISOString() });
    watchlist.set(profile.id, list);
  },
  async removeFromWatchlist(titleId: string): Promise<void> {
    await delay();
    const profile = watching();
    watchlist.set(profile.id, (watchlist.get(profile.id) ?? []).filter((item) => item.titleId !== titleId));
  },
};
