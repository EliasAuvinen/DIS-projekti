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
  planId: string;
  planName: string;
  status: 'active' | 'past_due' | 'cancelled' | 'expired';
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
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
