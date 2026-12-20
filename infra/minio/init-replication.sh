#!/bin/sh
# Run by the one-shot `minio-init` container (MinIO client `mc`).
#
# 1. Creates the bucket on both MinIO sites (minio-a, minio-b) with versioning
#    (bucket replication requires versioning).
# 2. Adds a replication rule minio-a -> minio-b, so every video uploaded to
#    minio-a is copied to minio-b (Part 1, section 3.4). The backend falls back
#    to minio-b if minio-a is down.
# 3. Blocks anonymous access: videos are only reachable through presigned URLs.
#
# Input (env):  MINIO_ROOT_USER, MINIO_ROOT_PASSWORD, MINIO_BUCKET
# Output:       replicated, private bucket on both sites. Safe to run again.
set -eu

BUCKET="${MINIO_BUCKET:-media}"

mc alias set site-a http://minio-a:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD"
mc alias set site-b http://minio-b:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD"

for site in site-a site-b; do
  mc mb --ignore-existing "$site/$BUCKET"
  mc version enable "$site/$BUCKET"
  mc anonymous set none "$site/$BUCKET"
done

# The pgsty/mc image has no grep/sed/awk, so match the JSON with a shell `case` pattern.
existing_rules="$(mc replicate ls "site-a/$BUCKET" --json 2>/dev/null || true)"
case "$existing_rules" in
  *'"Destination"'*)
    echo "Replication rule already exists."
    ;;
  *)
    echo "Adding replication rule site-a/$BUCKET -> site-b/$BUCKET ..."
    mc replicate add "site-a/$BUCKET" \
      --remote-bucket "http://${MINIO_ROOT_USER}:${MINIO_ROOT_PASSWORD}@minio-b:9000/${BUCKET}" \
      --replicate "delete,delete-marker,existing-objects" \
      --priority 1
    ;;
esac

# Smoke test: write a marker to site A and wait until it shows up on site B.
echo "replication check $(date -u +%FT%TZ)" | mc pipe "site-a/$BUCKET/_health/replication-check.txt"
for attempt in $(seq 1 30); do
  if mc stat "site-b/$BUCKET/_health/replication-check.txt" >/dev/null 2>&1; then
    echo "Replication works: marker object reached minio-b."
    exit 0
  fi
  sleep 2
done

echo "Marker object did not reach minio-b within 60 s." >&2
exit 1
