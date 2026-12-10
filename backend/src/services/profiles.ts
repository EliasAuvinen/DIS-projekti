/**
 * Profile management (Fig 2, Part 1 section 1: "up to 3 profiles per account").
 *
 * Profiles live in PostgreSQL on the account's regional shard. Every query is scoped to the
 * signed-in user's account, so nobody can read or change another household's profiles.
 * The 3-profile limit is enforced by a database trigger (safe under concurrent requests);
 * this module turns its error into a friendly 409.
 */
import type { AuthUser } from '../auth/keycloak.js';
import { cql } from '../db/cassandra.js';
import { getShard } from '../db/postgres.js';
import { HttpError } from '../errors.js';
import type { ProfileDto } from '../types/api.js';

export const MAX_PROFILES = 3;
export const LANGUAGES = ['fi', 'sv', 'en', 'no', 'da', 'is'] as const;
export const AVATARS = ['avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5', 'avatar-6'] as const;

export interface ProfileInput {
  name: string;
  avatar?: string;
  displayLanguage?: string;
  subtitleLanguage?: string | null;
  isKids?: boolean;
}

interface ProfileRow extends Record<string, unknown> {
  id: string;
  name: string;
  avatar: string;
  display_language: string;
  subtitle_language: string | null;
  is_kids: boolean;
  created_at: Date;
}

const PROFILE_COLUMNS = 'id, name, avatar, display_language, subtitle_language, is_kids, created_at';

/** Database row -> API object. */
export function toProfileDto(row: ProfileRow): ProfileDto {
  return {
    id: row.id,
    name: row.name,
    avatar: row.avatar,
    displayLanguage: row.display_language,
    subtitleLanguage: row.subtitle_language,
    isKids: row.is_kids,
  };
}

/**
 * Maps known PostgreSQL errors to HTTP errors; rethrows anything else.
 * @param error - error thrown by `pg`
 */
function translateDatabaseError(error: unknown): never {
  const { code, constraint } = error as { code?: string; constraint?: string };
  if (code === '23514' && constraint === 'profile_limit') {
    throw new HttpError(409, 'PROFILE_LIMIT', `An account can have at most ${MAX_PROFILES} profiles`);
  }
  if (code === '23505') {
    throw new HttpError(409, 'PROFILE_NAME_TAKEN', 'This account already has a profile with that name');
  }
  throw error;
}

/**
 * Lists the profiles of an account, oldest first.
 * @param user - signed-in user (decides the shard)
 * @param accountId - the user's account id
 */
export async function listProfiles(user: AuthUser, accountId: string): Promise<ProfileDto[]> {
  const rows = await getShard(user.region).read<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE account_id = $1 ORDER BY created_at, name`,
    [accountId],
  );
  return rows.map(toProfileDto);
}

/**
 * Returns one profile if it belongs to the account.
 * @param user - signed-in user (decides the shard)
 * @param accountId - the user's account id
 * @param profileId - profile to look up
 * @throws HttpError 404 if the profile does not exist or belongs to another account
 */
export async function getOwnedProfile(user: AuthUser, accountId: string, profileId: string): Promise<ProfileDto> {
  const rows = await getShard(user.region).read<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE id = $1 AND account_id = $2`,
    [profileId, accountId],
  );
  if (!rows[0]) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Profile not found');
  return toProfileDto(rows[0]);
}

/**
 * Creates a profile on the account's shard.
 * @param user - signed-in user
 * @param accountId - the user's account id
 * @param input - validated profile fields
 * @returns the new profile
 * @throws HttpError 409 PROFILE_LIMIT (already 3) or PROFILE_NAME_TAKEN
 */
export async function createProfile(user: AuthUser, accountId: string, input: ProfileInput): Promise<ProfileDto> {
  try {
    const rows = await getShard(user.region).write<ProfileRow>(
      `INSERT INTO profiles (account_id, name, avatar, display_language, subtitle_language, is_kids)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${PROFILE_COLUMNS}`,
      [accountId, input.name, input.avatar ?? 'avatar-1', input.displayLanguage ?? 'en', input.subtitleLanguage ?? null, input.isKids ?? false],
    );
    return toProfileDto(rows[0]!);
  } catch (error) {
    translateDatabaseError(error);
  }
}

/**
 * Updates the given fields of a profile owned by the account (others stay unchanged).
 * @param user - signed-in user
 * @param accountId - the user's account id
 * @param profileId - profile to change
 * @param changes - fields to change
 * @returns the updated profile
 * @throws HttpError 404 if not owned, 409 PROFILE_NAME_TAKEN
 */
export async function updateProfile(user: AuthUser, accountId: string, profileId: string, changes: Partial<ProfileInput>): Promise<ProfileDto> {
  const columns: Record<keyof ProfileInput, string> = {
    name: 'name', avatar: 'avatar', displayLanguage: 'display_language', subtitleLanguage: 'subtitle_language', isKids: 'is_kids',
  };
  const assignments: string[] = [];
  const values: unknown[] = [profileId, accountId];
  for (const [key, column] of Object.entries(columns) as Array<[keyof ProfileInput, string]>) {
    if (changes[key] !== undefined) {
      values.push(changes[key]);
      assignments.push(`${column} = $${values.length}`);
    }
  }
  if (assignments.length === 0) return getOwnedProfile(user, accountId, profileId);

  try {
    const rows = await getShard(user.region).write<ProfileRow>(
      `UPDATE profiles SET ${assignments.join(', ')} WHERE id = $1 AND account_id = $2 RETURNING ${PROFILE_COLUMNS}`,
      values,
    );
    if (!rows[0]) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Profile not found');
    return toProfileDto(rows[0]);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    translateDatabaseError(error);
  }
}

/**
 * Lists the "YYYY-MM" month keys from `from` up to and including `to` (history partition keys).
 * @param from - first month
 * @param to - last month
 */
export function monthsBetween(from: Date, to: Date): string[] {
  const months: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  while (cursor <= end) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

/**
 * Deletes the profile's watch history and progress from Cassandra (GDPR erasure, Part 1 5.1).
 * History is partitioned by (profile, month), so one DELETE per month since the profile was created.
 * @param profileId - deleted profile
 * @param createdAt - when the profile was created (first possible history month)
 */
async function deleteViewingData(profileId: string, createdAt: Date): Promise<void> {
  await cql('DELETE FROM progress_by_profile WHERE profile_id = ?', [profileId]);
  for (const month of monthsBetween(createdAt, new Date())) {
    await cql('DELETE FROM watch_history_by_profile_month WHERE profile_id = ? AND month = ?', [profileId, month]);
  }
}

/**
 * Deletes a profile owned by the account: the PostgreSQL row (its watch list goes with it via
 * ON DELETE CASCADE), then its viewing data in Cassandra. The last profile cannot be deleted.
 * @param user - signed-in user
 * @param accountId - the user's account id
 * @param profileId - profile to delete
 * @returns whether the Cassandra clean-up succeeded (the profile itself is gone either way)
 * @throws HttpError 404 if not owned, 409 LAST_PROFILE
 */
export async function deleteProfile(user: AuthUser, accountId: string, profileId: string): Promise<{ viewingDataDeleted: boolean }> {
  const deleted = await getShard(user.region).transaction(async (client) => {
    // Lock the account's profiles so two parallel deletes cannot remove the last two profiles.
    const owned = await client.query<{ id: string; created_at: Date }>(
      'SELECT id, created_at FROM profiles WHERE account_id = $1 ORDER BY id FOR UPDATE',
      [accountId],
    );
    const target = owned.rows.find((row) => row.id === profileId);
    if (!target) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Profile not found');
    if (owned.rows.length <= 1) throw new HttpError(409, 'LAST_PROFILE', 'An account needs at least one profile');
    await client.query('DELETE FROM profiles WHERE id = $1 AND account_id = $2', [profileId, accountId]);
    return target;
  });

  try {
    await deleteViewingData(profileId, deleted.created_at);
    return { viewingDataDeleted: true };
  } catch (error) {
    console.error(`[profiles] profile ${profileId} deleted, but Cassandra clean-up failed:`, (error as Error).message);
    return { viewingDataDeleted: false };
  }
}
