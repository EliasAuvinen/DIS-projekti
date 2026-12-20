import { setTimeout as delay } from 'node:timers/promises';
import { cassandraPeers } from '../db/cassandra.js';
import { minioStatus } from '../db/minio.js';
import { catalogueDb } from '../db/mongo.js';
import { shardPools } from '../db/postgres.js';
import type { ClusterNode, ClusterResponse } from '../types/api.js';

async function postgresNodes(): Promise<ClusterNode[]> {
  return Promise.all(shardPools().map(async ({ name, pool }) => {
    try {
      const { rows } = await pool.query(`
        SELECT pg_is_in_recovery() AS standby,
          (SELECT count(*) FROM accounts) AS accounts,
          (SELECT count(*) FROM profiles) AS profiles,
          (SELECT count(*) FROM invoices) AS invoices,
          (SELECT state || ' ' || sync_state FROM pg_stat_replication LIMIT 1) AS replication,
          (SELECT pg_wal_lsn_diff(sent_lsn, replay_lsn) FROM pg_stat_replication LIMIT 1) AS lag`);
      const info = rows[0];
      let role = 'No standby connected';
      if (info.standby) {
        role = 'Read-only standby';
      } else if (info.replication) {
        role = `${info.replication} · ${info.lag ?? '?'} bytes lag`;
      }
      const counts = `${info.accounts} accounts, ${info.profiles} profiles, ${info.invoices} invoices`;
      return { name, up: true, detail: `${role} · ${counts}` };
    } catch {
      return { name, up: false, detail: 'PostgreSQL check failed' };
    }
  }));
}

async function mongoNodes(): Promise<ClusterNode[]> {
  const db = await catalogueDb();
  const status = await db.admin().command({ replSetGetStatus: 1 }, { readPreference: 'nearest' });
  const count = await db.collection('titles').estimatedDocumentCount();
  return status.members.map((member: { name: string; health: number; stateStr: string }) => ({
    name: member.name.split(':')[0],
    up: member.health === 1,
    detail: `${member.stateStr} · ${count} titles in catalogue`,
  }));
}

// Give each database three seconds so one slow check doesn't block the page.
function check(name: string, nodes: Promise<ClusterNode[]>) {
  const unavailable = [{ name, up: false, detail: 'No status available' }];
  const timeout = delay(3000, unavailable, { ref: false });
  return Promise.race([nodes.catch(() => unavailable), timeout]);
}

/** Collect the four database checks for the demo page. */
export async function clusterStatus(): Promise<ClusterResponse> {
  const groups = await Promise.all([
    check('PostgreSQL', postgresNodes()),
    check('MongoDB', mongoNodes()),
    check('Cassandra', cassandraPeers()),
    check('MinIO', minioStatus()),
  ]);
  return { checkedAt: new Date().toISOString(), nodes: groups.flat() };
}
