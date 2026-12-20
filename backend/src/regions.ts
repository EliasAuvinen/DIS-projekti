/**
 * Countries, regions and the "which country is the user in" rule.
 *
 * Partitioning (Part 1, 3.3): every account lives on the PostgreSQL shard of its home region.
 * The prototype has two regions; the account's home country decides the region.
 */

export const REGIONS = ['fi', 'se'] as const;
export type Region = (typeof REGIONS)[number];

/** Countries that can appear in catalogue licensing. Only FI and SE are home countries of accounts. */
export const COUNTRIES = ['FI', 'SE', 'NO', 'DK', 'IS'] as const;
export type Country = (typeof COUNTRIES)[number];

const REGION_BY_HOME_COUNTRY: Record<string, Region> = { FI: 'fi', SE: 'se' };

/**
 * Maps an account's home country to its PostgreSQL shard region.
 * @param country - ISO country code from the Keycloak token, e.g. "FI"
 * @returns the region ("fi" | "se"), or null if the country has no region in the prototype
 */
export function regionForCountry(country: string | undefined): Region | null {
  if (!country) return null;
  return REGION_BY_HOME_COUNTRY[country.toUpperCase()] ?? null;
}

/** Type guard: is `value` one of the catalogue countries? */
export function isCountry(value: unknown): value is Country {
  return typeof value === 'string' && (COUNTRIES as readonly string[]).includes(value);
}

/**
 * Decides which country's catalogue a request sees.
 * Normally the user's home country; with DEMO_FEATURES on, the demo country switcher
 * (header `X-Demo-Country`) may override it.
 * @param homeCountry - country claim from the token
 * @param demoHeader - value of the `X-Demo-Country` header, if any
 * @param demoFeaturesEnabled - the DEMO_FEATURES flag
 * @returns the country used for licensing checks
 */
export function catalogueCountry(
  homeCountry: Country,
  demoHeader: string | undefined,
  demoFeaturesEnabled: boolean,
): Country {
  if (demoFeaturesEnabled && demoHeader) {
    const requested = demoHeader.trim().toUpperCase();
    if (isCountry(requested)) return requested;
  }
  return homeCountry;
}
