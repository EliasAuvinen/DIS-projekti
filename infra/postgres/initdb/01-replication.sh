#!/bin/bash
# Runs once, when a PostgreSQL *primary* is initialised (docker-entrypoint-initdb.d).
#
# Input (env):  POSTGRES_USER, POSTGRES_DB, REPLICATION_USER, REPLICATION_PASSWORD, STANDBY_NAME
# Output:       a replication role, a physical replication slot "<STANDBY_NAME>_slot"
#               and a pg_hba.conf rule that lets the standby stream WAL.
set -eo pipefail  # no -u: the entrypoint may source this file into its own shell

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
	CREATE ROLE ${REPLICATION_USER} WITH REPLICATION LOGIN PASSWORD '${REPLICATION_PASSWORD}';
	-- The slot keeps WAL on the primary until the standby has received it.
	SELECT pg_create_physical_replication_slot('${STANDBY_NAME}_slot');
EOSQL

# "host all all all" does not cover replication connections; they need their own rule.
echo "host replication ${REPLICATION_USER} all scram-sha-256" >> "$PGDATA/pg_hba.conf"
