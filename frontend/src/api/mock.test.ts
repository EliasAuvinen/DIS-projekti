import { beforeEach, expect, it, vi } from 'vitest';
import { mockApi, setMockContext } from './mock';

beforeEach(async () => {
  const { profiles } = await mockApi.listProfiles();
  setMockContext('FI', profiles[0]!.id);
});

it('finds all available titles by their shared cast', async () => {
  const harbour = await mockApi.title('t-000001');
  const tennis = await mockApi.title('t-000002');
  expect(harbour.actors).toEqual(tennis.actors);
  expect(harbour.directors).toEqual(tennis.directors);

  const results = await mockApi.searchCatalogue({ q: harbour.actors[0]!.toUpperCase() });
  expect(results.total).toBe(results.availableInCountry);
  expect(results.items.map(item => item.id)).toContain(harbour.id);
});

it('applies the same filters to actor and title searches', async () => {
  const movies = await mockApi.searchCatalogue({ q: 'Gunnarsson', type: 'movie' });
  expect(movies.items.length).toBeGreaterThan(0);
  expect(movies.items.every(item => item.type === 'movie')).toBe(true);
  expect((await mockApi.searchCatalogue({ q: 'Silent Harbour', type: 'series' })).total).toBe(1);
  expect((await mockApi.searchCatalogue({ q: 'Silent Harbour', type: 'movie' })).total).toBe(0);
});

it('rejects an old plan change without adding another invoice', async () => {
  let saved: string | null = null;
  vi.stubGlobal('localStorage', {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  });
  try {
    const before = await mockApi.subscription();
    const version = before.subscription!.version;
    await mockApi.changePlan('premium', version);
    await expect(mockApi.changePlan('basic', version)).rejects.toMatchObject({ status: 409 });

    const after = await mockApi.subscription();
    expect(after.subscription?.planId).toBe('premium');
    expect(after.invoices).toHaveLength(before.invoices.length + 1);
  } finally {
    vi.unstubAllGlobals();
  }
});
