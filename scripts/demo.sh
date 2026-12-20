#!/bin/bash
# Short commands for the terminal next to the browser in the recording.
set -e
cd "$(dirname "$0")/.."
. ./.env
export MSYS_NO_PATHCONV=1

pg_query() {
  docker compose exec -T "$1" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$2"
}

case "$1" in
  counts)
    for region in fi se; do
      pg_query "pg-$region-primary" "SELECT region, count(*) AS accounts,
        (SELECT count(*) FROM profiles) AS profiles, (SELECT count(*) FROM invoices) AS invoices
        FROM accounts GROUP BY region;"
    done
    ;;
  standby)
    pg_query pg-fi-standby "SELECT pg_is_in_recovery() AS standby, name, display_language, subtitle_language
      FROM profiles JOIN accounts ON accounts.id = profiles.account_id
      WHERE email = 'anna.virtanen@example.com' ORDER BY name;"
    ;;
  progress)
    id=$(docker compose exec -T pg-fi-primary psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
      "SELECT profiles.id FROM profiles JOIN accounts ON accounts.id = profiles.account_id
       WHERE email = 'anna.virtanen@example.com' AND name = 'Anna';")
    if [[ -z "$id" ]]; then echo "Anna's profile was not found"; exit 1; fi
    docker compose exec -T cassandra-1 cqlsh -e "SELECT episode_id, position_sec, updated_at
      FROM nordflix.progress_by_profile WHERE profile_id = $id AND title_id = 't-000001';"
    ;;
  stop|start)
    case "$2" in
      mongo-1|mongo-2|mongo-3|cassandra-2|minio-a) docker compose "$1" "$2" ;;
      *) echo "Choose one MongoDB member, cassandra-2 or minio-a"; exit 1 ;;
    esac
    ;;
  *) echo "Use counts, standby, progress, stop <node> or start <node>"; exit 1 ;;
esac
