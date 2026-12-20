/** Month keys used as part of the Cassandra history partition key (profile_id, month). */

/**
 * @param date - a moment
 * @returns its month as "YYYY-MM" (UTC), e.g. "2026-11"
 */
export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Lists the "YYYY-MM" month keys from `from` up to and including `to`.
 * @param from - first month
 * @param to - last month
 */
export function monthsBetween(from: Date, to: Date): string[] {
  const months: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  while (cursor <= end) {
    months.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}
