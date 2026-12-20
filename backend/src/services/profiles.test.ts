/**
 * Tests of the profile service with the database modules mocked:
 * error mapping (limit, duplicate name), ownership scoping, last-profile rule and GDPR clean-up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../auth/keycloak.js';
import { HttpError } from '../errors.js';

const shard = { read: vi.fn(), write: vi.fn(), transaction: vi.fn() };
const cql = vi.fn();
vi.mock('../db/postgres.js', () => ({ getShard: vi.fn(() => shard) }));
vi.mock('../db/cassandra.js', () => ({ cql: (...args: unknown[]) => cql(...args) }));

const { createProfile, deleteProfile, monthsBetween, updateProfile } = await import('./profiles.js');
const { getShard } = await import('../db/postgres.js');

const anna: AuthUser = {
  keycloakId: '00000000-0000-4000-8000-000000000001', email: 'anna.virtanen@example.com', fullName: 'Anna Virtanen',
  roles: ['account_owner', 'profile_user'], country: 'FI', region: 'fi',
};
const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';
const row = { id: PROFILE, name: 'Mikko', avatar: 'avatar-2', display_language: 'fi', subtitle_language: null, is_kids: false, created_at: new Date('2026-10-15') };

/** Builds a fake transaction client whose query() answers from a list of results, in order. */
function fakeClient(results: Array<{ rows: unknown[] }>) {
  const query = vi.fn(async (_sql: string, _params?: unknown[]) => results.shift() ?? { rows: [] });
  shard.transaction.mockImplementation(async (work: (client: { query: typeof query }) => Promise<unknown>) => work({ query }));
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  cql.mockResolvedValue(undefined);
});

describe('createProfile', () => {
  it('writes to the shard of the user region and returns the API shape', async () => {
    shard.write.mockResolvedValue([row]);
    const profile = await createProfile(anna, ACCOUNT, { name: 'Mikko', avatar: 'avatar-2', displayLanguage: 'fi' });
    expect(getShard).toHaveBeenCalledWith('fi');
    expect(shard.write.mock.calls[0]![1]).toEqual([ACCOUNT, 'Mikko', 'avatar-2', 'fi', null, false]);
    expect(profile).toEqual({ id: PROFILE, name: 'Mikko', avatar: 'avatar-2', displayLanguage: 'fi', subtitleLanguage: null, isKids: false });
  });

  it('turns the max-3 trigger error into 409 PROFILE_LIMIT', async () => {
    shard.write.mockRejectedValue(Object.assign(new Error('limit'), { code: '23514', constraint: 'profile_limit' }));
    await expect(createProfile(anna, ACCOUNT, { name: 'Fourth' })).rejects.toMatchObject({ status: 409, code: 'PROFILE_LIMIT' });
  });

  it('turns a duplicate name into 409 PROFILE_NAME_TAKEN', async () => {
    shard.write.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(createProfile(anna, ACCOUNT, { name: 'Anna' })).rejects.toMatchObject({ code: 'PROFILE_NAME_TAKEN' });
  });
});

describe('updateProfile', () => {
  it('only updates the given columns and scopes the update to the account', async () => {
    shard.write.mockResolvedValue([{ ...row, display_language: 'sv' }]);
    await updateProfile(anna, ACCOUNT, PROFILE, { displayLanguage: 'sv', subtitleLanguage: null });
    const [sql, params] = shard.write.mock.calls[0]!;
    expect(sql).toContain('SET display_language = $3, subtitle_language = $4 WHERE id = $1 AND account_id = $2');
    expect(params).toEqual([PROFILE, ACCOUNT, 'sv', null]);
  });

  it('is 404 when the profile belongs to someone else (no row updated)', async () => {
    shard.write.mockResolvedValue([]);
    await expect(updateProfile(anna, ACCOUNT, PROFILE, { name: 'X' })).rejects.toMatchObject({ status: 404 });
  });
});

describe('deleteProfile', () => {
  it('refuses to delete the last profile', async () => {
    fakeClient([{ rows: [{ id: PROFILE, created_at: row.created_at }] }]);
    await expect(deleteProfile(anna, ACCOUNT, PROFILE)).rejects.toMatchObject({ status: 409, code: 'LAST_PROFILE' });
  });

  it('is 404 for a profile of another account', async () => {
    fakeClient([{ rows: [{ id: 'other-1', created_at: row.created_at }, { id: 'other-2', created_at: row.created_at }] }]);
    await expect(deleteProfile(anna, ACCOUNT, PROFILE)).rejects.toBeInstanceOf(HttpError);
  });

  it('deletes the row, then progress and every history month partition in Cassandra', async () => {
    const query = fakeClient([{ rows: [{ id: 'keep', created_at: row.created_at }, { id: PROFILE, created_at: row.created_at }] }, { rows: [] }]);
    const result = await deleteProfile(anna, ACCOUNT, PROFILE);
    expect(result).toEqual({ viewingDataDeleted: true });
    expect(query.mock.calls[1]![0]).toContain('DELETE FROM profiles');
    expect(cql.mock.calls[0]).toEqual(['DELETE FROM progress_by_profile WHERE profile_id = ?', [PROFILE]]);
    const months = cql.mock.calls.slice(1).map((call) => (call[1] as string[])[1]);
    expect(months[0]).toBe('2026-10');
    expect(months.length).toBeGreaterThanOrEqual(3);
  });

  it('still reports success for the profile if the Cassandra clean-up fails', async () => {
    fakeClient([{ rows: [{ id: 'keep', created_at: row.created_at }, { id: PROFILE, created_at: row.created_at }] }, { rows: [] }]);
    cql.mockRejectedValue(new Error('cassandra down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await deleteProfile(anna, ACCOUNT, PROFILE)).toEqual({ viewingDataDeleted: false });
  });
});

describe('monthsBetween', () => {
  it('lists every month including both ends, across a year boundary', () => {
    expect(monthsBetween(new Date('2025-11-20'), new Date('2026-02-01'))).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });
});
