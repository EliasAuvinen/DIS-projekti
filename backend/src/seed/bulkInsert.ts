/**
 * Multi-row INSERT helper for the seed: sends rows in chunks of `INSERT ... VALUES (...), (...), ...`
 * with bind parameters, much faster than one statement per row.
 */
import type { TransactionClient } from '../db/postgres.js';

/** PostgreSQL allows at most 65535 bind parameters per statement. */
const MAX_PARAMETERS = 60_000;

/**
 * Builds one parameterised multi-row INSERT statement.
 * @param table - table name (trusted, from code)
 * @param columns - column names (trusted, from code)
 * @param rowCount - number of rows in this statement
 * @returns SQL text with $1..$n placeholders
 */
export function buildInsertSql(table: string, columns: string[], rowCount: number): string {
  const tuples = Array.from({ length: rowCount }, (_, row) =>
    `(${columns.map((_, column) => `$${row * columns.length + column + 1}`).join(', ')})`,
  );
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`;
}

/**
 * Inserts many rows, split into statements that stay under the parameter limit.
 * @param client - client inside a transaction
 * @param table - target table
 * @param columns - column names, in the same order as the values in each row
 * @param rows - one array of values per row
 * @returns number of inserted rows
 */
export async function bulkInsert(client: TransactionClient, table: string, columns: string[], rows: unknown[][]): Promise<number> {
  const chunkSize = Math.max(1, Math.min(1000, Math.floor(MAX_PARAMETERS / columns.length)));
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    await client.query(buildInsertSql(table, columns, chunk.length), chunk.flat());
  }
  return rows.length;
}
