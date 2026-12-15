/**
 * HTTP-level tests of the parts of the API that need no database:
 * health, authentication errors, role checks, and token claim mapping.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { claimsToUser, TokenError, type AuthUser } from './auth/keycloak.js';

const staffUser: AuthUser = {
  keycloakId: '00000000-0000-4000-8000-000000000009',
  email: 'kimmo.content@nordflix.example',
  fullName: 'Kimmo Laine',
  roles: ['content_manager'],
  country: 'FI',
  region: 'fi',
};

let baseUrl = '';
let close: () => void = () => undefined;

beforeAll(async () => {
  const app = createApp({
    demoFeatures: true,
    verifyToken: async (token) => {
      if (token === 'staff-token') return staffUser;
      if (token === 'owner-token') return { ...staffUser, roles: ['account_owner', 'profile_user'] };
      throw new TokenError('bad token');
    },
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterAll(() => close());

describe('API without database', () => {
  it('GET /api/health answers without a token', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok' });
  });

  it('GET /api/me without a token is 401', async () => {
    const response = await fetch(`${baseUrl}/api/me`);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
  });

  it('GET /api/me with an invalid token is 401', async () => {
    const response = await fetch(`${baseUrl}/api/me`, { headers: { Authorization: 'Bearer nope' } });
    expect(response.status).toBe(401);
  });

  it('GET /api/me as staff is 403 (staff have no customer account)', async () => {
    const response = await fetch(`${baseUrl}/api/me`, { headers: { Authorization: 'Bearer staff-token' } });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'NOT_A_CUSTOMER' } });
  });

  it('staff cannot create profiles (403 before any database access)', async () => {
    const response = await fetch(`${baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { Authorization: 'Bearer staff-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Kimmo' }),
    });
    expect(response.status).toBe(403);
  });

  it('rejects invalid profile input with 400 before touching the database', async () => {
    const response = await fetch(`${baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '<script>', displayLanguage: 'xx' }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('rejects a non-UUID profile id with 400', async () => {
    const response = await fetch(`${baseUrl}/api/profiles/not-a-uuid`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ok' }),
    });
    expect(response.status).toBe(400);
  });

  it('per-profile endpoints need an X-Profile-Id header', async () => {
    const response = await fetch(`${baseUrl}/api/catalogue`, { headers: { Authorization: 'Bearer owner-token' } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'PROFILE_REQUIRED' } });
  });

  it('staff cannot use the customer catalogue', async () => {
    const response = await fetch(`${baseUrl}/api/catalogue/rows`, { headers: { Authorization: 'Bearer staff-token' } });
    expect(response.status).toBe(403);
  });

  it('validates search parameters, title ids and progress reports before any database access', async () => {
    const headers = { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' };
    expect((await fetch(`${baseUrl}/api/catalogue?type=podcast`, { headers })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/titles/../../etc`, { headers })).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/titles/t-1`, { headers })).status).toBe(400);
    const wrongEpisode = await fetch(`${baseUrl}/api/playback/progress`, {
      method: 'PUT', headers,
      body: JSON.stringify({ titleId: 't-000001', episodeId: 't-000002-s1e1', positionSec: 10, durationSec: 2700 }),
    });
    expect(wrongEpisode.status).toBe(400);
    const tooLong = await fetch(`${baseUrl}/api/playback/progress`, {
      method: 'PUT', headers,
      body: JSON.stringify({ titleId: 't-000001', episodeId: '', positionSec: 10, durationSec: 999_999 }),
    });
    expect(tooLong.status).toBe(400);
    expect((await fetch(`${baseUrl}/api/history?month=2026-13`, { headers })).status).toBe(400);
  });

  it('only account owners can view billing or change a plan', async () => {
    const headers = { Authorization: 'Bearer staff-token' };
    expect((await fetch(baseUrl + '/api/subscription', { headers })).status).toBe(403);
    expect((await fetch(baseUrl + '/api/subscription/change', { headers, method: 'POST' })).status).toBe(403);
  });

  it('requires a valid plan and version and refuses full card details', async () => {
    const headers = { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' };
    for (const body of [{ planId: 'premium' }, { planId: 'none', version: 1 }]) {
      const result = await fetch(baseUrl + '/api/subscription/change', {
        headers, method: 'POST', body: JSON.stringify(body),
      });
      expect(result.status).toBe(400);
    }
    const card = await fetch(baseUrl + '/api/subscription/payment-method', {
      headers, method: 'PUT', body: JSON.stringify({ brand: 'Visa', last4: '4242', number: 'test' }),
    });
    expect(card.status).toBe(400);
  });

  it('cluster status needs login and is hidden when demo features are disabled', async () => {
    expect((await fetch(baseUrl + '/api/cluster')).status).toBe(401);
    const server = createApp({ demoFeatures: false, verifyToken: async () => staffUser }).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
      const response = await fetch(url + '/api/cluster', { headers: { Authorization: 'Bearer staff-token' } });
      expect(response.status).toBe(404);
    } finally {
      server.close();
    }
  });

  it('unknown routes are 404 JSON', async () => {
    const response = await fetch(`${baseUrl}/nothing-here`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

describe('claimsToUser', () => {
  const claims = {
    sub: '00000000-0000-4000-8000-000000000001',
    email: 'anna.virtanen@example.com',
    name: 'Anna Virtanen',
    country: 'FI',
    realm_access: { roles: ['default-roles-nordflix', 'account_owner', 'profile_user', 'offline_access'] },
  };

  it('maps a customer token to user, roles and shard region', () => {
    expect(claimsToUser(claims)).toEqual({
      keycloakId: claims.sub,
      email: claims.email,
      fullName: 'Anna Virtanen',
      roles: ['account_owner', 'profile_user'],
      country: 'FI',
      region: 'fi',
    });
  });

  it('rejects a customer without a valid home country', () => {
    expect(() => claimsToUser({ ...claims, country: 'NO' })).toThrow(TokenError);
    expect(() => claimsToUser({ ...claims, country: undefined })).toThrow(TokenError);
  });

  it('builds the name from given/family name when "name" is missing', () => {
    expect(claimsToUser({ ...claims, name: undefined, given_name: 'Anna', family_name: 'V' }).fullName).toBe('Anna V');
  });
});
