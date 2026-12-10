/**
 * Small seeded random-number helpers, so every seed run produces the same mock data.
 * Algorithm: mulberry32 (public-domain 32-bit PRNG by Tommy Ettinger), see REFERENCES.md.
 */

export interface Random {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [min, max] (both inclusive). */
  int(min: number, max: number): number;
  /** True with probability `p`. */
  chance(p: number): boolean;
  /** One element of a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** One key of `weights`, chosen proportionally to its weight. */
  weighted<K extends string>(weights: Record<K, number>): K;
  /** `count` distinct elements (or all of them if fewer). */
  sample<T>(items: readonly T[], count: number): T[];
  /** Date uniformly between `from` and `to`. */
  dateBetween(from: Date, to: Date): Date;
}

/**
 * Creates a deterministic random generator.
 * @param seed - any 32-bit integer; the same seed gives the same sequence
 * @returns the generator
 */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const random: Random = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (items) => {
      if (items.length === 0) throw new Error('pick() from an empty array');
      return items[Math.floor(next() * items.length)]!;
    },
    weighted: (weights) => {
      const entries = Object.entries(weights) as Array<[keyof typeof weights, number]>;
      const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
      let roll = next() * total;
      for (const [key, weight] of entries) {
        roll -= weight;
        if (roll < 0) return key;
      }
      return entries[entries.length - 1]![0];
    },
    sample: (items, count) => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      }
      return copy.slice(0, Math.min(count, copy.length));
    },
    dateBetween: (from, to) => new Date(from.getTime() + next() * (to.getTime() - from.getTime())),
  };
  return random;
}

/** Days -> milliseconds. */
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Adds whole calendar months, keeping the day of month (clamped to 28 so it always exists).
 * @param date - start date
 * @param months - months to add (may be negative)
 */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCDate(Math.min(result.getUTCDate(), 28));
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

/**
 * Turns "Mäkinen Åsa" into "makinen.asa"-style ASCII for e-mail addresses.
 * @param text - any name
 */
export function asciiSlug(text: string, separator = '.'): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, separator)
    .replace(new RegExp(`^\\${separator}+|\\${separator}+$`, 'g'), '');
}
