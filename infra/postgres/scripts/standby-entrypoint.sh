#!/bin/bash
# Entrypoint of a PostgreSQL *standby* container.
#
# First start (empty data directory):
#   1. wait until the primary accepts connections
#   2. copy the primary with pg_basebackup (-R writes standby.signal)
#   3. set application_name so the primary recognises this node as its synchronous standby
# Every start: run PostgreSQL as a read-only hot standby.
#
# Input (env):  PRIMARY_HOST, STANDBY_NAME, POSTGRES_USER, REPLICATION_USER, REPLICATION_PASSWORD
set -euo pipefail

PGDATA="${PGDATA:-/var/lib/postgresql/data}"
mkdir -p "$PGDATA"
chown -R postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "[standby] waiting for primary ${PRIMARY_HOST} ..."
  until pg_isready -h "$PRIMARY_HOST" -p 5432 -U "$POSTGRES_USER" >/dev/null 2>&1; do
    sleep 2
  done

  echo "[standby] cloning ${PRIMARY_HOST} with pg_basebackup ..."
  PGPASSWORD="$REPLICATION_PASSWORD" gosu postgres pg_basebackup \
    --host="$PRIMARY_HOST" --port=5432 --username="$REPLICATION_USER" \
    --pgdata="$PGDATA" --wal-method=stream --slot="${STANDBY_NAME}_slot" \
    --write-recovery-conf --progress

  # Later lines in postgresql.auto.conf win over the ones pg_basebackup wrote.
  cat >> "$PGDATA/postgresql.auto.conf" <<EOF
primary_conninfo = 'host=${PRIMARY_HOST} port=5432 user=${REPLICATION_USER} password=${REPLICATION_PASSWORD} application_name=${STANDBY_NAME}'
primary_slot_name = '${STANDBY_NAME}_slot'
# Copied from the primary; a standby has no standby of its own (matters only after promotion).
synchronous_standby_names = ''
EOF
  chown postgres:postgres "$PGDATA/postgresql.auto.conf"
  echo "[standby] clone finished"
fi

exec gosu postgres postgres -D "$PGDATA" -c hot_standby=on
