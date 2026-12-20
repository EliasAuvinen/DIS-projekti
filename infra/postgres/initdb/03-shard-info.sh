#!/bin/bash
# Runs once on each primary after 02-schema.sql.
# Records which region this shard serves, so the shard itself rejects accounts of another region.
#
# Input (env):  SHARD_REGION ("fi" or "se")
# Output:       one row in shard_info
set -eo pipefail  # no -u: the entrypoint may source this file into its own shell

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -c "INSERT INTO shard_info (region) VALUES ('${SHARD_REGION}');"
