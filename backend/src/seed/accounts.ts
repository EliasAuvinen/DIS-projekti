/**
 * Generates PostgreSQL data for one regional shard: accounts, profiles, subscriptions,
 * payment methods (brand + last 4 digits only), monthly invoices and subscription events.
 * Demo users from demo-users.json get exactly the data described there.
 * Pure function: no database access.
 */
import { randomUUID } from 'node:crypto';
import { fakerFI, fakerSV } from '@faker-js/faker';
import type { Region } from '../regions.js';
import type { DemoUser } from './demoUsers.js';
import { addMonths, asciiSlug, DAY_MS, type Random } from './random.js';

export type PlanId = 'basic' | 'standard' | 'premium';
export const PLAN_PRICES_CENTS: Record<PlanId, number> = { basic: 799, standard: 1299, premium: 1799 };

export interface ProfileSeed {
  id: string;
  accountId: string;
  name: string;
  avatar: string;
  displayLanguage: string;
  subtitleLanguage: string | null;
  isKids: boolean;
  createdAt: Date;
}

export interface InvoiceSeed {
  id: string;
  planId: PlanId;
  amountCents: number;
  status: 'paid' | 'failed' | 'refunded';
  periodStart: Date;
  periodEnd: Date;
  issuedAt: Date;
}

export interface EventSeed {
  eventType: 'created' | 'plan_changed' | 'cancelled';
  fromPlan: PlanId | null;
  toPlan: PlanId | null;
  createdAt: Date;
}

export interface AccountSeed {
  id: string;
  keycloakUserId: string | null;
  email: string;
  fullName: string;
  country: 'FI' | 'SE';
  region: Region;
  consentWatchHistory: boolean;
  createdAt: Date;
  /** Index into demo-users.json for demo accounts, otherwise null. */
  isDemo: boolean;
  profiles: ProfileSeed[];
  subscription: {
    id: string;
    planId: PlanId;
    status: 'active' | 'past_due' | 'cancelled';
    startedAt: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
  };
  paymentMethod: { id: string; providerCustomerId: string; brand: string; last4: string; expMonth: number; expYear: number };
  invoices: InvoiceSeed[];
  events: EventSeed[];
}

const AVATARS = ['avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5', 'avatar-6'];

/**
 * Builds the monthly invoices and plan-change events from a list of billed plans (oldest first).
 * @param plans - plan billed for each month, oldest first
 * @param firstPeriodStart - start of the first billing period
 * @param random - generator (for occasional refunds)
 * @param lastFailed - mark the newest invoice as failed (past_due subscriptions)
 */
function billingHistory(plans: PlanId[], firstPeriodStart: Date, random: Random | null, lastFailed: boolean) {
  const invoices: InvoiceSeed[] = [];
  const events: EventSeed[] = [];
  plans.forEach((planId, index) => {
    const periodStart = addMonths(firstPeriodStart, index);
    const periodEnd = new Date(addMonths(firstPeriodStart, index + 1).getTime() - DAY_MS);
    const isLast = index === plans.length - 1;
    invoices.push({
      id: randomUUID(),
      planId,
      amountCents: PLAN_PRICES_CENTS[planId],
      status: isLast && lastFailed ? 'failed' : random?.chance(0.01) ? 'refunded' : 'paid',
      periodStart,
      periodEnd,
      issuedAt: periodStart,
    });
    const previous = plans[index - 1];
    if (previous && previous !== planId) {
      events.push({ eventType: 'plan_changed', fromPlan: previous, toPlan: planId, createdAt: new Date(periodStart.getTime() - 2 * DAY_MS) });
    }
  });
  return { invoices, events };
}

/**
 * Creates the account seed for one demo user, exactly as described in demo-users.json.
 * @param demo - demo user with an `account` section
 * @param now - reference "today"
 */
export function demoAccount(demo: DemoUser & { account: NonNullable<DemoUser['account']> }, now: Date): AccountSeed {
  const accountId = randomUUID();
  const months = demo.account.invoicePlans.length;
  // First billing day: the 1st of the month, `months` months ago, so the newest invoice is this month's.
  const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const firstPeriodStart = addMonths(thisMonth, -(months - 1));
  const createdAt = new Date(firstPeriodStart.getTime() - DAY_MS);
  const { invoices, events } = billingHistory(demo.account.invoicePlans as PlanId[], firstPeriodStart, null, false);
  const status = demo.account.status ?? 'active';
  events.unshift({ eventType: 'created', fromPlan: null, toPlan: demo.account.invoicePlans[0] as PlanId, createdAt });
  if (status === 'cancelled') events.push({ eventType: 'cancelled', fromPlan: demo.account.plan as PlanId, toPlan: null, createdAt: new Date(now.getTime() - 3 * DAY_MS) });

  return {
    id: accountId,
    keycloakUserId: demo.id,
    email: demo.email,
    fullName: `${demo.firstName} ${demo.lastName}`,
    country: demo.country as 'FI' | 'SE',
    region: demo.country === 'FI' ? 'fi' : 'se',
    consentWatchHistory: true,
    createdAt,
    isDemo: true,
    profiles: demo.account.profiles.map((profile, index) => ({
      id: randomUUID(),
      accountId,
      name: profile.name,
      avatar: AVATARS[index % AVATARS.length]!,
      displayLanguage: profile.displayLanguage,
      subtitleLanguage: profile.subtitleLanguage,
      isKids: profile.isKids ?? false,
      createdAt: new Date(createdAt.getTime() + index * 60_000),
    })),
    subscription: {
      id: randomUUID(),
      planId: demo.account.plan as PlanId,
      status,
      startedAt: createdAt,
      currentPeriodEnd: addMonths(thisMonth, 1),
      cancelAtPeriodEnd: status === 'cancelled',
    },
    paymentMethod: {
      id: randomUUID(),
      providerCustomerId: `mock_cus_demo_${demo.id.slice(-4)}`,
      ...demo.account.card,
    },
    invoices,
    events,
  };
}

/**
 * Generates `count` mock accounts for one region (demo accounts are added separately).
 * @param random - deterministic generator
 * @param region - "fi" (Finnish names, country FI) or "se" (Swedish names, country SE)
 * @param count - number of accounts
 * @param now - reference "today"
 */
export function generateAccounts(random: Random, region: Region, count: number, now: Date): AccountSeed[] {
  const faker = region === 'fi' ? fakerFI : fakerSV;
  const country = region === 'fi' ? 'FI' : 'SE';
  const homeLanguage = region === 'fi' ? 'fi' : 'sv';
  const accounts: AccountSeed[] = [];

  for (let n = 1; n <= count; n++) {
    const accountId = randomUUID();
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const createdAt = new Date(now.getTime() - random.int(20, 730) * DAY_MS);

    // Profiles: owner first, then household members with distinct names.
    const profileCount = Number(random.weighted({ 1: 25, 2: 35, 3: 40 }));
    const names = new Set<string>([firstName]);
    while (names.size < profileCount) names.add(random.chance(0.1) ? 'Kids' : faker.person.firstName());
    const profiles: ProfileSeed[] = [...names].map((name, index) => {
      const displayLanguage = random.weighted({ [homeLanguage]: 80, en: 20 } as Record<string, number>);
      return {
        id: randomUUID(),
        accountId,
        name,
        avatar: random.pick(AVATARS),
        displayLanguage,
        subtitleLanguage: random.chance(0.6) ? displayLanguage : null,
        isKids: name === 'Kids',
        // Later profiles were added after the account, but never in the future.
        createdAt: new Date(Math.min(createdAt.getTime() + index * random.int(1, 90) * DAY_MS, now.getTime() - DAY_MS)),
      };
    });

    // Billing: one invoice per month since the account was created; the plan sometimes changes.
    const billingDay = new Date(createdAt);
    const monthsBilled = Math.max(1, Math.floor((now.getTime() - createdAt.getTime()) / (30.44 * DAY_MS)) + 1);
    const status = random.weighted({ active: 88, past_due: 4, cancelled: 8 });
    const plans: PlanId[] = [];
    let plan = random.weighted<PlanId>({ basic: 30, standard: 50, premium: 20 });
    for (let month = 0; month < monthsBilled; month++) {
      if (month > 0 && random.chance(0.04)) plan = random.weighted<PlanId>({ basic: 30, standard: 50, premium: 20 });
      plans.push(plan);
    }
    const { invoices, events } = billingHistory(plans, billingDay, random, status === 'past_due');
    events.unshift({ eventType: 'created', fromPlan: null, toPlan: plans[0]!, createdAt });
    const currentPeriodEnd = addMonths(billingDay, monthsBilled);
    if (status === 'cancelled') {
      events.push({ eventType: 'cancelled', fromPlan: plan, toPlan: null, createdAt: new Date(now.getTime() - random.int(1, 25) * DAY_MS) });
    }

    accounts.push({
      id: accountId,
      keycloakUserId: null,
      email: `${asciiSlug(firstName)}.${asciiSlug(lastName)}.${region}${n}@example.com`,
      fullName: `${firstName} ${lastName}`,
      country,
      region,
      consentWatchHistory: random.chance(0.92),
      createdAt,
      isDemo: false,
      profiles,
      subscription: {
        id: randomUUID(),
        planId: plan,
        status,
        startedAt: createdAt,
        currentPeriodEnd,
        cancelAtPeriodEnd: status === 'cancelled',
      },
      paymentMethod: {
        id: randomUUID(),
        providerCustomerId: `mock_cus_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
        brand: random.weighted({ Visa: 55, Mastercard: 38, Amex: 7 }),
        last4: String(random.int(0, 9999)).padStart(4, '0'),
        expMonth: random.int(1, 12),
        expYear: random.int(now.getUTCFullYear() + 1, now.getUTCFullYear() + 5),
      },
      invoices,
      events,
    });
  }
  return accounts;
}
