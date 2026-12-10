/**
 * PostgreSQL shard router (Part 1, sections 3.3 and 3.4).
 *
 * Each region has its own shard = one primary + one synchronous standby:
 *   fi -> pg-fi-primary / pg-fi-standby,  se -> pg-se-primary / pg-se-standby
 *
 * - Writes and transactions always go to the primary of the account's region.
 * - Reads go to the primary; if it cannot be reached they fall back to the read-only standby,
 *   so users can still browse their profiles while the primary is down.
 * - Transactions are retried on deadlock (40P01) and serialization failure (40001).
 */
import pg from 'pg';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import type { Region } from '../regions.js';
import { recordServedBy } from '../requestContext.js';

type QueryParams = unknown[];
type Row = Record<string, unknown>;

interface ShardNodes {
  primary: pg.Pool;
  standby: pg.Pool;
  primaryName: string;
  standbyName: string;
}

/** SQLSTATE codes worth retrying the whole transaction for. */
const RETRYABLE_TRANSACTION_ERRORS = new Set(['40P01', '40001']);
/** Errors that mean "this node is unreachable", not "the query is wrong". */
const CONNECTION_ERROR_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', '57P01', '57P03']);

/**
 * Creates a connection pool for one node.
 * @param hostAndPort - "host:port", e.g. "pg-fi-primary:5432"
 */
function createPool(hostAndPort: string): pg.Pool {
  const [host, port] = hostAndPort.split(':');
  const pool = new pg.Pool({
    host,
    port: Number(port ?? 5432),
    user: config.POSTGRES_USER,
    password: config.POSTGRES_PASSWORD,
    database: config.POSTGRES_DB,
    max: 10,
    connectionTimeoutMillis: 2000, // fail fast so the standby fallback kicks in quickly
    idleTimeoutMillis: 30_000,
  });
  // An idle client losing its connection (e.g. node stopped) must not crash the process.
  pool.on('error', (error) => console.warn(`[postgres] idle client error on ${hostAndPort}: ${error.message}`));
  return pool;
}

/** Container name for a "host:port" setting (used in X-Served-By). */
function nodeName(hostAndPort: string, fallback: string): string {
  const host = hostAndPort.split(':')[0] ?? '';
  return host === 'localhost' || host === '127.0.0.1' ? fallback : host;
}

const shards: Record<Region, ShardNodes> = {
  fi: {
    primary: createPool(config.PG_FI_PRIMARY),
    standby: createPool(config.PG_FI_STANDBY),
    primaryName: nodeName(config.PG_FI_PRIMARY, 'pg-fi-primary'),
    standbyName: nodeName(config.PG_FI_STANDBY, 'pg-fi-standby'),
  },
  se: {
    primary: createPool(config.PG_SE_PRIMARY),
    standby: createPool(config.PG_SE_STANDBY),
    primaryName: nodeName(config.PG_SE_PRIMARY, 'pg-se-primary'),
    standbyName: nodeName(config.PG_SE_STANDBY, 'pg-se-standby'),
  },
};

/**
 * True if the error means the node could not be reached (as opposed to a bad query).
 * @param error - anything thrown by `pg`
 */
export function isConnectionError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code && CONNECTION_ERROR_CODES.has(code)) return true;
  const message = (error as Error | null)?.message ?? '';
  return /timeout exceeded when trying to connect|Connection terminated/i.test(message);
}

/** A database client bound to one transaction (see Shard.transaction). */
export type TransactionClient = Pick<pg.PoolClient, 'query'>;

/** Access to one regional shard. Obtain with getShard(region). */
export interface Shard {
  region: Region;
  /**
   * Runs a read-only query. Uses the primary; falls back to the standby if the primary is unreachable.
   * @returns the result rows
   */
  read<T extends Row = Row>(sql: string, params?: QueryParams): Promise<T[]>;
  /**
   * Runs a single writing statement on the primary (autocommit; with synchronous replication the
   * call returns only after the standby has the change).
   * @throws HttpError 503 if the primary is unreachable
   */
  write<T extends Row = Row>(sql: string, params?: QueryParams): Promise<T[]>;
  /**
   * Runs `work` inside BEGIN/COMMIT on the primary. Rolls back on error and retries the whole
   * function up to `retries` times on deadlock / serialization failure.
   * @returns whatever `work` returns
   */
  transaction<T>(work: (client: TransactionClient) => Promise<T>, retries?: number): Promise<T>;
}

/**
 * Returns the shard for a region.
 * @param region - "fi" or "se" (from the signed-in user's home country)
 */
export function getShard(region: Region): Shard {
  const nodes = shards[region];

  const unavailable = (cause: unknown) => {
    console.warn(`[postgres] ${nodes.primaryName} unreachable: ${(cause as Error).message}`);
    return new HttpError(503, 'REGION_READ_ONLY', `The ${region.toUpperCase()} region is read-only right now. Please try again shortly.`);
  };

  return {
    region,

    async read<T extends Row = Row>(sql: string, params: QueryParams = []) {
      try {
        const result = await nodes.primary.query<T>(sql, params);
        recordServedBy(nodes.primaryName);
        return result.rows;
      } catch (error) {
        if (!isConnectionError(error)) throw error;
        console.warn(`[postgres] ${nodes.primaryName} unreachable, reading from ${nodes.standbyName}`);
        const result = await nodes.standby.query<T>(sql, params);
        recordServedBy(nodes.standbyName);
        return result.rows;
      }
    },

    async write<T extends Row = Row>(sql: string, params: QueryParams = []) {
      try {
        const result = await nodes.primary.query<T>(sql, params);
        recordServedBy(nodes.primaryName);
        return result.rows;
      } catch (error) {
        if (isConnectionError(error)) throw unavailable(error);
        throw error;
      }
    },

    async transaction<T>(work: (client: TransactionClient) => Promise<T>, retries = 3) {
      for (let attempt = 1; ; attempt++) {
        let client: pg.PoolClient;
        try {
          client = await nodes.primary.connect();
        } catch (error) {
          if (isConnectionError(error)) throw unavailable(error);
          throw error;
        }
        try {
          await client.query('BEGIN');
          const result = await work(client);
          await client.query('COMMIT'); // waits for the synchronous standby
          recordServedBy(nodes.primaryName);
          return result;
        } catch (error) {
          await client.query('ROLLBACK').catch(() => undefined);
          const code = (error as { code?: string }).code;
          if (code && RETRYABLE_TRANSACTION_ERRORS.has(code) && attempt <= retries) {
            console.warn(`[postgres] ${code} on ${nodes.primaryName}, retrying (${attempt}/${retries})`);
            await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
            continue;
          }
          throw error;
        } finally {
          client.release();
        }
      }
    },
  };
}

/** Low-level access for the seed and the cluster-status page: the raw pools of every node. */
export function shardPools(): Array<{ region: Region; role: 'primary' | 'standby'; name: string; pool: pg.Pool }> {
  return (Object.keys(shards) as Region[]).flatMap((region) => [
    { region, role: 'primary' as const, name: shards[region].primaryName, pool: shards[region].primary },
    { region, role: 'standby' as const, name: shards[region].standbyName, pool: shards[region].standby },
  ]);
}

/** Closes every pool (graceful shutdown, end of seed). */
export async function closePostgres(): Promise<void> {
  await Promise.all(shardPools().map(({ pool }) => pool.end()));
}
