/**
 * Resolves "who is watching" for per-profile endpoints: the X-Profile-Id header must name a profile
 * of the signed-in user's account (checked in PostgreSQL on the account's shard).
 *
 * The player saves progress every 10 seconds, so verified (user, profile) pairs are cached for a
 * short time. Profile edits and deletes call forgetProfile so the cache never outlives a change.
 */
import type { Request } from 'express';
import { currentUser } from '../auth/middleware.js';
import type { AuthUser } from '../auth/keycloak.js';
import { HttpError } from '../errors.js';
import type { ProfileDto } from '../types/api.js';
import { findOrProvisionAccount, type AccountRow } from './accounts.js';
import { getOwnedProfile } from './profiles.js';

export interface ProfileContext {
  user: AuthUser;
  account: AccountRow;
  profile: ProfileDto;
}

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { value: Omit<ProfileContext, 'user'>; expiresAt: number }>();

const profileIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Returns the signed-in user, their account and the watching profile.
 * @param req - request that passed requireAuth
 * @throws HttpError 400 PROFILE_REQUIRED if the header is missing or malformed, 404 if the profile is not the user's
 */
export async function requireProfile(req: Request): Promise<ProfileContext> {
  const user = currentUser(req);
  const profileId = req.header('x-profile-id')?.trim();
  if (!profileId || !profileIdPattern.test(profileId)) {
    throw new HttpError(400, 'PROFILE_REQUIRED', 'Choose a profile first (X-Profile-Id header)');
  }
  const key = `${user.keycloakId}:${profileId}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return { user, ...cached.value };

  const { account } = await findOrProvisionAccount(user);
  const profile = await getOwnedProfile(user, account.id, profileId);
  cache.set(key, { value: { account, profile }, expiresAt: Date.now() + CACHE_TTL_MS });
  return { user, account, profile };
}

/**
 * Drops cached lookups of a profile (after it was edited or deleted).
 * @param profileId - changed profile
 */
export function forgetProfile(profileId: string): void {
  for (const key of cache.keys()) {
    if (key.endsWith(`:${profileId}`)) cache.delete(key);
  }
}
