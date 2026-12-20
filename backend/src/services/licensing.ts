/**
 * Regional licensing and entitlement rules (Part 1, sections 1 and 4.1):
 * a title may be shown in a country only inside one of its availability windows, and playback
 * additionally needs an active subscription. Pure functions plus the matching MongoDB filter,
 * so the rule is written once and used by search, rows, title pages and playback.
 */
import type { Filter } from 'mongodb';
import type { Country } from '../regions.js';
import type { SubscriptionSummaryDto } from '../types/api.js';
import type { Availability, TitleDocument } from '../types/catalogue.js';

/** Kids profiles only see titles rated up to this age. */
export const KIDS_MAX_AGE_RATING = 7;

/**
 * MongoDB filter: published titles licensed in `country` at `now`
 * (uses the `availability_country_window` index).
 * @param country - viewer's country
 * @param now - moment to check
 * @param kids - also restrict to kids' age ratings
 */
export function licensedFilter(country: Country, now: Date, kids = false): Filter<TitleDocument> {
  const filter: Filter<TitleDocument> = {
    status: 'published',
    availability: {
      $elemMatch: { country, from: { $lte: now }, $or: [{ until: null }, { until: { $gte: now } }] },
    },
  };
  if (kids) filter.ageRating = { $lte: KIDS_MAX_AGE_RATING };
  return filter;
}

/**
 * The availability window that is open in `country` at `now`, or the next upcoming one.
 * @param title - catalogue document
 * @param country - viewer's country
 * @param now - moment to check
 * @returns the window and whether it is open now; null if the title has no window in that country
 */
export function licenceWindow(title: Pick<TitleDocument, 'availability' | 'status'>, country: Country, now: Date): { window: Availability; licensedNow: boolean } | null {
  const windows = title.availability.filter((window) => window.country === country);
  const open = windows.find((window) => window.from <= now && (window.until === null || window.until >= now));
  if (open) return { window: open, licensedNow: title.status === 'published' };
  const upcoming = windows.filter((window) => window.from > now).sort((a, b) => a.from.getTime() - b.from.getTime())[0];
  const last = windows.sort((a, b) => (b.until?.getTime() ?? 0) - (a.until?.getTime() ?? 0))[0];
  const window = upcoming ?? last;
  return window ? { window, licensedNow: false } : null;
}

/**
 * Same rule as licensedFilter, for a document already in memory.
 * @returns true if the title may be shown in `country` at `now`
 */
export function isLicensed(title: Pick<TitleDocument, 'availability' | 'status'>, country: Country, now: Date): boolean {
  return licenceWindow(title, country, now)?.licensedNow ?? false;
}

export type EntitlementDenial = 'SUBSCRIPTION_INACTIVE' | 'NOT_AVAILABLE_IN_COUNTRY' | 'KIDS_RESTRICTED';

export interface EntitlementInput {
  subscription: SubscriptionSummaryDto | null;
  title: Pick<TitleDocument, 'availability' | 'status' | 'ageRating'>;
  country: Country;
  isKidsProfile: boolean;
  now: Date;
}

/**
 * May this profile play this title now? (Part 1, 3.3 "Start playback".)
 * A subscription counts as active while its status is `active` or `past_due` (payment retry grace
 * period) and the paid period has not ended. A cancelled subscription is refused.
 * @returns null if allowed, otherwise the reason for the refusal
 */
export function checkEntitlement(input: EntitlementInput): EntitlementDenial | null {
  const { subscription, title, country, isKidsProfile, now } = input;
  const subscriptionOk = subscription !== null
    && (subscription.status === 'active' || subscription.status === 'past_due')
    && new Date(subscription.currentPeriodEnd) >= now;
  if (!subscriptionOk) return 'SUBSCRIPTION_INACTIVE';
  if (!isLicensed(title, country, now)) return 'NOT_AVAILABLE_IN_COUNTRY';
  if (isKidsProfile && title.ageRating > KIDS_MAX_AGE_RATING) return 'KIDS_RESTRICTED';
  return null;
}
