/**
 * DEVELOPMENT ONLY: in-memory stand-in for the backend, enabled with VITE_MOCK_API=true.
 * Lets the UI be developed and checked without Docker, Keycloak or databases.
 * It imitates the real API's rules (max 3 profiles, unique names, keep one profile) and error codes,
 * but stores nothing: a page reload starts again from Anna's demo data. Inactive unless the flag is set.
 */
import { ApiRequestError } from './errors';
import type { DeleteProfileResponse, MeResponse, ProfileDto, ProfileInputDto, ProfilesResponse } from './types';

const MAX_PROFILES = 3;
let profiles: ProfileDto[] = [
  { id: 'mock-anna', name: 'Anna', avatar: 'avatar-1', displayLanguage: 'fi', subtitleLanguage: 'fi', isKids: false },
  { id: 'mock-mikko', name: 'Mikko', avatar: 'avatar-2', displayLanguage: 'fi', subtitleLanguage: 'fi', isKids: false },
  { id: 'mock-jorma', name: 'Jorma', avatar: 'avatar-3', displayLanguage: 'fi', subtitleLanguage: null, isKids: false },
];

/** Waits a little, like a network call would. */
const delay = () => new Promise((resolve) => setTimeout(resolve, 150));

/** Throws 409 PROFILE_NAME_TAKEN if another profile already has `name`. */
function assertUniqueName(name: string, exceptId?: string): void {
  if (profiles.some((p) => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase())) {
    throw new ApiRequestError(409, 'PROFILE_NAME_TAKEN', 'This account already has a profile with that name');
  }
}

export const mockApi = {
  async me(): Promise<MeResponse> {
    await delay();
    return {
      account: { id: 'mock-account', email: 'anna.virtanen@example.com', fullName: 'Anna Virtanen', homeCountry: 'FI', region: 'fi', createdNow: false },
      roles: ['account_owner', 'profile_user'],
      catalogueCountry: 'FI',
      profiles: [...profiles],
      subscription: { planId: 'standard', planName: 'Standard', status: 'active', currentPeriodEnd: '2027-01-01T00:00:00.000Z', cancelAtPeriodEnd: false },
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
      id: `mock-${Date.now()}`, name: input.name, avatar: input.avatar ?? 'avatar-1',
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
};
