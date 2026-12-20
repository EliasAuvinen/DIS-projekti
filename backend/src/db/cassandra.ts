/**
 * Cassandra access for watch history and playback progress (Part 1, sections 3.2-3.4).
 *
 * Keyspace `nordflix` has replication factor 2 (every row on both nodes). Reads and writes use
 * consistency ONE: one node is enough, so the service keeps working when a node is down, and a
 * position may take a moment to show up on another device (accepted in Part 1).
 */
import { lookup } from 'node:dns/promises';
import cassandra from 'cassandra-driver';
import { config } from '../config.js';
import { recordServedBy } from '../requestContext.js';

const client = new cassandra.Client({
  contactPoints: config.cassandraContactPoints,
  localDataCenter: config.CASSANDRA_DC,
  keyspace: config.CASSANDRA_KEYSPACE,
  queryOptions: { consistency: cassandra.types.consistencies.one, prepare: true },
  socketOptions: { connectTimeout: 5000, readTimeout: 10_000 },
});

let connected: Promise<void> | null = null;

/** Connects once (lazily). */
async function ensureConnected(): Promise<void> {
  connected ??= Promise.all([client.connect(), resolveContactPointNames()]).then(() => undefined);
  try {
    await connected;
  } catch (error) {
    connected = null;
    throw error;
  }
}

/**
 * Executes one CQL statement (prepared, consistency ONE) and records which node coordinated it.
 * @param cql - statement with `?` placeholders
 * @param params - values for the placeholders
 * @returns the driver's result set
 */
export async function cql(cql: string, params: unknown[] = []): Promise<cassandra.types.ResultSet> {
  await ensureConnected();
  const result = await client.execute(cql, params);
  recordServedBy(cassandraNodeName(result.info.queriedHost?.toString() ?? 'cassandra'));
  return result;
}

/**
 * Runs the same statement for many parameter sets with bounded concurrency (used by the seed).
 * @param cqlStatement - statement with `?` placeholders
 * @param rows - one parameter array per execution
 * @param concurrency - how many requests may be in flight at once
 */
export async function cqlMany(cqlStatement: string, rows: unknown[][], concurrency = 64): Promise<void> {
  await ensureConnected();
  await cassandra.concurrent.executeConcurrent(client, cqlStatement, rows, { concurrencyLevel: concurrency });
}

/**
 * Maps a node address such as "172.18.0.7:9042" to its container name ("cassandra-2") using the
 * IPs that the configured contact points resolved to; unknown addresses are returned unchanged.
 */
function cassandraNodeName(address: string): string {
  const ip = address.split(':')[0] ?? address;
  return nameByIp.get(ip) ?? address;
}

/** IP -> container name, filled once from the contact points (e.g. "cassandra-1:9042"). */
const nameByIp = new Map<string, string>();
async function resolveContactPointNames(): Promise<void> {
  await Promise.all(
    config.cassandraContactPoints.map(async (point) => {
      const host = point.split(':')[0] ?? point;
      if (host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return;
      try {
        const { address } = await lookup(host);
        nameByIp.set(address, host);
      } catch {
        // Name not resolvable here (e.g. running outside Docker): keep raw addresses.
      }
    }),
  );
}

/** The driver keeps track of which peers are up, even if one stops answering. */
export async function cassandraPeers() {
  await ensureConnected();
  return client.hosts.values().map((host) => ({
    name: cassandraNodeName(host.address),
    up: host.isUp(),
    detail: `Cassandra · ${host.datacenter} · ${host.rack}`,
  }));
}

/** Closes the connection (graceful shutdown, end of seed). */
export async function closeCassandra(): Promise<void> {
  if (connected) await client.shutdown();
  connected = null;
}

export { cassandra };
