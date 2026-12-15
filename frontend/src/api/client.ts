/** Nordflix API client. Requests include the access token, selected profile and country. */
import { accessToken } from '../auth/keycloak';
import { ApiRequestError } from './errors';
import { mockApi, setMockContext } from './mock';
import type {
  ApiError, CatalogueResponse, CatalogueRowsResponse, ClusterResponse, Country, DeleteProfileResponse,
  HistoryResponse, MeResponse, PaymentMethod, SubscriptionResponse,
  PlaybackStartRequest, PlaybackStartResponse, ProfileDto, ProfileInputDto, ProfilesResponse, ProgressRequest,
  ProgressResponse, TitleDetailsDto, TitleType, WatchlistResponse,
} from './types';
import { PROFILE_HEADER } from './types';

export { ApiRequestError };

/** VITE_MOCK_API=true swaps the real backend for the in-memory mock (development only). */
export const MOCK_API = import.meta.env.VITE_MOCK_API === 'true';

let demoCountry: Country | null = null;
let profileId: string | null = null;

/** Sets (or clears with null) the watching profile sent in X-Profile-Id. */
export function setProfileId(id: string | null): void {
  profileId = id;
  if (MOCK_API) setMockContext(demoCountry, profileId);
}

/** Sets (or clears with null) the country sent in X-Demo-Country. */
export function setDemoCountry(country: Country | null): void {
  demoCountry = country;
  if (MOCK_API) setMockContext(demoCountry, profileId);
}

/**
 * Calls the API and parses the JSON answer.
 * @param method - HTTP method
 * @param path - path below /api, e.g. "/profiles"
 * @param body - JSON body (optional)
 * @returns the parsed response body
 * @throws ApiRequestError for non-2xx responses
 */
async function request<T>(method: string, path: string, body?: unknown, options: { keepalive?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${await accessToken()}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (demoCountry) headers['X-Demo-Country'] = demoCountry;
  if (profileId) headers[PROFILE_HEADER] = profileId;

  const response = await fetch(`/api${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), keepalive: options.keepalive,
  });

  const text = await response.text();
  const data: unknown = text ? JSON.parse(text) : undefined;
  if (!response.ok) {
    const error = (data as ApiError | undefined)?.error;
    throw new ApiRequestError(response.status, error?.code ?? 'HTTP_ERROR', error?.message ?? `Request failed (${response.status})`);
  }
  return data as T;
}

const realApi = {
  /** GET /api/me — account, profiles, subscription (provisions the account on first login). */
  me: () => request<MeResponse>('GET', '/me'),

  subscription: () => request<SubscriptionResponse>('GET', '/subscription'),
  changePlan: (planId: string, version: number) => request<void>('POST', '/subscription/change', { planId, version }),
  cancelPlan: (version: number, cancel: boolean) => request<void>('POST', '/subscription/cancel', { version, cancel }),
  changeCard: (card: PaymentMethod) => request<void>('PUT', '/subscription/payment-method', card),
  cluster: () => request<ClusterResponse>('GET', '/cluster'),

  /** GET /api/profiles */
  listProfiles: () => request<ProfilesResponse>('GET', '/profiles'),
  /** POST /api/profiles */
  createProfile: (input: ProfileInputDto) => request<ProfileDto>('POST', '/profiles', input),
  /** PATCH /api/profiles/:id */
  updateProfile: (id: string, changes: Partial<ProfileInputDto>) => request<ProfileDto>('PATCH', `/profiles/${id}`, changes),
  /** DELETE /api/profiles/:id */
  deleteProfile: (id: string) => request<DeleteProfileResponse>('DELETE', `/profiles/${id}`),

  searchCatalogue: (query: CatalogueQuery) => request<CatalogueResponse>('GET', `/catalogue${toQueryString(query)}`),
  /** GET /api/catalogue/rows — Continue watching + Popular in <country>. */
  catalogueRows: () => request<CatalogueRowsResponse>('GET', '/catalogue/rows'),
  title: (id: string) => request<TitleDetailsDto>('GET', `/titles/${id}`),

  /** POST /api/playback/:id/start — entitlement check, presigned video URL, resume position. */
  startPlayback: (titleId: string, body: PlaybackStartRequest = {}) => request<PlaybackStartResponse>('POST', `/playback/${titleId}/start`, body),
  /** PUT /api/playback/progress — `keepalive` lets the last report survive closing the page. */
  saveProgress: (body: ProgressRequest, keepalive = false) => request<ProgressResponse>('PUT', '/playback/progress', body, { keepalive }),
  /** GET /api/history?month=YYYY-MM — one Cassandra partition. */
  history: (month: string) => request<HistoryResponse>('GET', `/history?month=${encodeURIComponent(month)}`),

  /** GET /api/watchlist — My list. */
  watchlist: () => request<WatchlistResponse>('GET', '/watchlist'),
  /** PUT /api/watchlist/:id */
  addToWatchlist: (titleId: string) => request<void>('PUT', `/watchlist/${titleId}`),
  /** DELETE /api/watchlist/:id */
  removeFromWatchlist: (titleId: string) => request<void>('DELETE', `/watchlist/${titleId}`),
};

export interface CatalogueQuery {
  q?: string;
  type?: TitleType;
  genre?: string;
  year?: number;
  lang?: string;
  limit?: number;
  offset?: number;
}

/**
 * Builds "?a=1&b=x" from the defined, non-empty values.
 * @param query - parameters
 */
export function toQueryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** The API used by the app: the real backend, or the in-memory mock when VITE_MOCK_API=true. */
export const api: typeof realApi = MOCK_API ? mockApi : realApi;
