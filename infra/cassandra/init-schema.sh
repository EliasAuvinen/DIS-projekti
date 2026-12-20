#!/bin/bash
# Run by the one-shot `cassandra-init` container after both nodes are healthy.
# Applies schema.cql (keyspace with RF 2 + tables). Safe to run again (IF NOT EXISTS).
#
# Input (env):  CASSANDRA_DC, the datacenter name used in the replication settings
# Output:       keyspace `nordflix` with its tables, exit code 0
set -euo pipefail

DC="${CASSANDRA_DC:-dc_nordic}"
SCHEMA_FILE=/tmp/schema.cql
sed "s/__DC__/${DC}/g" /init/schema.cql > "$SCHEMA_FILE"

# Both nodes report healthy before they agree on the ring; retry until the schema applies.
for attempt in $(seq 1 30); do
  if cqlsh cassandra-1 -f "$SCHEMA_FILE"; then
    echo "Schema applied. Ring status:"
    cqlsh cassandra-1 -e "SELECT peer, data_center FROM system.peers;"
    exit 0
  fi
  echo "cqlsh failed (attempt ${attempt}/30), retrying in 5 s ..."
  sleep 5
done

echo "Could not apply the Cassandra schema." >&2
exit 1
