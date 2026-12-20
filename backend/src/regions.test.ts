import { describe, expect, it } from 'vitest';
import { catalogueCountry, regionForCountry } from './regions.js';

describe('regionForCountry', () => {
  it('maps home countries to their shard region', () => {
    expect(regionForCountry('FI')).toBe('fi');
    expect(regionForCountry('se')).toBe('se');
  });
  it('returns null for countries without a region', () => {
    expect(regionForCountry('NO')).toBeNull();
    expect(regionForCountry(undefined)).toBeNull();
  });
});

describe('catalogueCountry (demo country switcher)', () => {
  it('uses the home country when demo features are off', () => {
    expect(catalogueCountry('FI', 'NO', false)).toBe('FI');
  });
  it('lets the X-Demo-Country header override when demo features are on', () => {
    expect(catalogueCountry('FI', 'no', true)).toBe('NO');
  });
  it('ignores unknown countries in the header', () => {
    expect(catalogueCountry('SE', 'US', true)).toBe('SE');
  });
});
