/**
 * Typed HTTP client for the Nordflix API.
 * - attaches the Keycloak access token,
 * - sends the demo country (X-Demo-Country) when the demo switcher is used,
 * - turns error responses into ApiRequestError with the backend's code and message,
 * - reports the X-Served-By header (demo feature) to listeners such as the footer badge.
 */
import { accessToken } from '../auth/keycloak';
import { ApiRequestError } from './errors';
import { mockApi } from './mock';
import type {
  ApiError, Country, DeleteProfileResponse, MeResponse, ProfileDto, ProfileInputDto, ProfilesResponse,
} from './types';

export { ApiRequestError };

/** VITE_MOCK_API=true swaps the real backend for the in-memory mock (development only). */
export const MOCK_API = import.meta.env.VITE_MOCK_API === 'true';

// ------------------------------------------------------------------ demo country + served-by
let demoCountry: Country | null = null;

/** Sets (or clears with null) the country sent in X-Demo-Country. */
export function setDemoCountry(country: Country | null): void {
  demoCountry = country;
}

type ServedByListener = (nodes: string, path: string) => void;
const servedByListeners = new Set<ServedByListener>();

/**
 * Subscribes to the X-Served-By header of every API response.
 * @returns an unsubscribe function
 */
export function onServedBy(listener: ServedByListener): () => void {
  servedByListeners.add(listener);
  return () => servedByListeners.delete(listener);
}

// ------------------------------------------------------------------ core request
/**
 * Calls the API and parses the JSON answer.
 * @param method - HTTP method
 * @param path - path below /api, e.g. "/profiles"
 * @param body - JSON body (optional)
 * @returns the parsed response body
 * @throws ApiRequestError for non-2xx responses
 */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${await accessToken()}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (demoCountry) headers['X-Demo-Country'] = demoCountry;

  const response = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

  const servedBy = response.headers.get('X-Served-By');
  if (servedBy) servedByListeners.forEach((listener) => listener(servedBy, `${method} /api${path}`));

  const text = await response.text();
  const data: unknown = text ? JSON.parse(text) : undefined;
  if (!response.ok) {
    const error = (data as ApiError | undefined)?.error;
    throw new ApiRequestError(response.status, error?.code ?? 'HTTP_ERROR', error?.message ?? `Request failed (${response.status})`);
  }
  return data as T;
}

// ------------------------------------------------------------------ endpoints
const realApi = {
  /** GET /api/me — account, profiles, subscription (provisions the account on first login). */
  me: () => request<MeResponse>('GET', '/me'),

  /** GET /api/profiles */
  listProfiles: () => request<ProfilesResponse>('GET', '/profiles'),
  /** POST /api/profiles */
  createProfile: (input: ProfileInputDto) => request<ProfileDto>('POST', '/profiles', input),
  /** PATCH /api/profiles/:id */
  updateProfile: (id: string, changes: Partial<ProfileInputDto>) => request<ProfileDto>('PATCH', `/profiles/${id}`, changes),
  /** DELETE /api/profiles/:id */
  deleteProfile: (id: string) => request<DeleteProfileResponse>('DELETE', `/profiles/${id}`),
};

/** The API used by the app: the real backend, or the in-memory mock when VITE_MOCK_API=true. */
export const api: typeof realApi = MOCK_API ? mockApi : realApi;
