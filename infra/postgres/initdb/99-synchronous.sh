#!/bin/bash
# Runs last during primary initialisation.
# Turns on synchronous replication: from now on a COMMIT returns only after the
# standby named STANDBY_NAME has written the change (Part 1, section 3.4).
#
# It is set with ALTER SYSTEM (postgresql.auto.conf) instead of on the command line,
# because the temporary server that runs these init scripts would otherwise wait
# forever for a standby that does not exist yet. The real server reads it on start.
#
# Input (env):  STANDBY_NAME, e.g. "pg_fi_standby" (must match the standby's application_name)
set -eo pipefail  # no -u: the entrypoint may source this file into its own shell

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -c "ALTER SYSTEM SET synchronous_standby_names = 'FIRST 1 (${STANDBY_NAME})';"
