#!/bin/bash
# Prints the partitioning / replication state of every Nordflix store.
# Used to verify milestone M0 and to show the setup in the demo video.
#
# Usage (repo root, stack running):  bash scripts/check-cluster.sh
# Input:  .env in the repo root (database users/passwords)
# Output: one section per store; exit code 1 if any check failed.

cd "$(dirname "$0")/.." || exit 1
set -a; . ./.env; set +a
export MSYS_NO_PATHCONV=1   # Git Bash on Windows: do not rewrite /paths in docker arguments

failures=0
section() { printf '\n=== %s\n' "$1"; }
fail() { echo "FAIL: $1"; failures=$((failures + 1)); }

psql_at() { # psql_at <container> <sql>  -> unaligned, tuples-only output
  docker exec "$1" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "$2"
}

# ------------------------------------------------------------------ PostgreSQL
section "PostgreSQL shards (primary -> synchronous standby)"
for shard in fi se; do
  primary="pg-${shard}-primary"; standby="pg-${shard}-standby"
  rep=$(psql_at "$primary" "SELECT application_name || ' state=' || state || ' sync_state=' || sync_state FROM pg_stat_replication;")
  echo "$primary streams to: ${rep:-<nothing>}"
  [[ "$rep" == *"sync_state=sync"* ]] || fail "$primary has no synchronous standby"

  recovery=$(psql_at "$standby" "SELECT pg_is_in_recovery();")
  echo "$standby read-only standby: $recovery"
  [[ "$recovery" == "t" ]] || fail "$standby is not in recovery mode"

  echo "$primary serves region: $(psql_at "$primary" "SELECT region FROM shard_info;")   plans: $(psql_at "$standby" "SELECT count(*) FROM plans;") (read on standby)"

  # Write on the primary, then read the same value back on the standby.
  marker="check-$(date +%s)-$RANDOM"
  psql_at "$primary" "INSERT INTO replication_check (id, marker) VALUES (1, '$marker') ON CONFLICT (id) DO UPDATE SET marker = EXCLUDED.marker, written_at = now();" >/dev/null
  seen=$(psql_at "$standby" "SELECT marker FROM replication_check WHERE id = 1;")
  if [[ "$seen" == "$marker" ]]; then echo "write on $primary visible on $standby: yes"; else fail "write on $primary not visible on $standby"; fi

  # Partitioning guard: the shard must refuse an account of the other region.
  other=$([[ $shard == fi ]] && echo se || echo fi)
  if psql_at "$primary" "INSERT INTO accounts (email, full_name, country, region) VALUES ('guard-$RANDOM@example.com', 'Guard Test', '${other^^}', '$other');" >/dev/null 2>&1; then
    fail "$primary accepted an account of region $other"
  else
    echo "$primary rejects accounts of region '$other': yes"
  fi
done

# ------------------------------------------------------------------ MongoDB
section "MongoDB replica set ${MONGO_REPLICA_SET}"
rs=$(docker exec mongo-1 mongosh --quiet --eval 'rs.status().members.map(m => m.name + " " + m.stateStr + " health=" + m.health).join("\n")')
echo "$rs"
[[ $(grep -c "PRIMARY" <<<"$rs") -eq 1 && $(grep -c "SECONDARY" <<<"$rs") -eq 2 ]] || fail "replica set is not 1 primary + 2 secondaries"
echo "titles indexes: $(docker exec mongo-1 mongosh --quiet "$MONGO_DB" --eval 'db.titles.getIndexes().map(i => i.name).join(", ")')"

# ------------------------------------------------------------------ Cassandra
section "Cassandra ring"
ring=$(docker exec cassandra-1 nodetool status 2>/dev/null)
echo "$ring" | grep -E "^(Datacenter|UN|DN|UJ|--)"
[[ $(grep -c "^UN" <<<"$ring") -eq 2 ]] || fail "Cassandra does not have 2 nodes Up/Normal"
echo "keyspace: $(docker exec cassandra-1 cqlsh -e "SELECT replication FROM system_schema.keyspaces WHERE keyspace_name = 'nordflix';" | sed -n '4p' | xargs)"

# ------------------------------------------------------------------ MinIO
section "MinIO bucket replication (minio-a -> minio-b)"
docker run --rm --network nordflix --entrypoint sh \
  -e U="$MINIO_ROOT_USER" -e P="$MINIO_ROOT_PASSWORD" -e B="$MINIO_BUCKET" \
  pgsty/mc:RELEASE.2026-11-12T00-00-00Z -c '
    mc alias set a http://minio-a:9000 "$U" "$P" >/dev/null &&
    mc alias set b http://minio-b:9000 "$U" "$P" >/dev/null &&
    echo "objects on minio-a: $(mc ls --recursive a/$B | wc -l)   on minio-b: $(mc ls --recursive b/$B | wc -l)" &&
    mc replicate ls a/$B' || fail "could not read MinIO replication"

# ------------------------------------------------------------------ Keycloak
section "Keycloak realm nordflix (token for demo user anna)"
token_json=$(curl -s -X POST "http://localhost:8080/realms/nordflix/protocol/openid-connect/token" \
  -d grant_type=password -d client_id=nordflix-web \
  -d username=anna.virtanen@example.com -d 'password=Nordflix123!')
access_token=$(sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p' <<<"$token_json")
if [[ -z "$access_token" ]]; then
  fail "could not get a token: $token_json"
else
  payload=$(cut -d. -f2 <<<"$access_token" | tr '_-' '/+')
  while (( ${#payload} % 4 )); do payload="${payload}="; done
  claims=$(base64 -d <<<"$payload" 2>/dev/null)
  echo "country: $(grep -o '"country":"[^"]*"' <<<"$claims")"
  echo "aud:     $(grep -o '"aud":[^,]*' <<<"$claims")"
  echo "roles:   $(grep -o '"realm_access":{[^}]*}' <<<"$claims")"
  [[ "$claims" == *'"country":"FI"'* ]] || fail "token has no country=FI claim"
  [[ "$claims" == *'account_owner'* ]] || fail "token has no account_owner role"
fi

section "Result"
if (( failures == 0 )); then echo "All checks passed."; else echo "$failures check(s) failed."; exit 1; fi
