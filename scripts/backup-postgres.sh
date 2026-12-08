#!/usr/bin/env bash
# PostgreSQL backup for I Love Meow (Neon) to private Backblaze B2.
# B2 applies server-side encryption at rest (SSE-B2, AES-256) to new uploads.
# Requires pg_dump, pg_restore, and AWS CLI.
set -Eeuo pipefail
umask 077

: "${DATABASE_URL:?Set DATABASE_URL to a read-only Neon backup-role connection string}"
: "${B2_KEY_ID:?Set B2_KEY_ID to a bucket-restricted Backblaze application key ID}"
: "${B2_APPLICATION_KEY:?Set B2_APPLICATION_KEY to the matching Backblaze application key}"
: "${B2_BUCKET:?Set B2_BUCKET to the private backup bucket}"
: "${B2_REGION:?Set B2_REGION to the bucket region, e.g. us-east-005}"

# GitHub secrets can accidentally contain a copied leading/trailing newline.
# Trim surrounding whitespace without ever printing credential values.
trim_outer_whitespace() {
  printf '%s' "$1" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//'
}

DATABASE_URL="$(trim_outer_whitespace "$DATABASE_URL")"
B2_KEY_ID="$(trim_outer_whitespace "$B2_KEY_ID")"
B2_APPLICATION_KEY="$(trim_outer_whitespace "$B2_APPLICATION_KEY")"
B2_BUCKET="$(trim_outer_whitespace "$B2_BUCKET")"
B2_REGION="$(trim_outer_whitespace "$B2_REGION")"

# Fail clearly if a credential still contains internal whitespace.
if [[ "$B2_KEY_ID" =~ [[:space:]] || "$B2_APPLICATION_KEY" =~ [[:space:]] ]]; then
  echo "ERROR: Backblaze credential secret contains internal whitespace. Re-save it without spaces or line breaks."
  exit 1
fi

command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v aws >/dev/null

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASENAME="ilovemeow-postgres-$STAMP"
DUMP="$WORK_DIR/$BASENAME.dump"
ENDPOINT="https://s3.$B2_REGION.backblazeb2.com"
KEY="${BACKUP_PREFIX:-postgres}/$BASENAME.dump"

export AWS_ACCESS_KEY_ID="$B2_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
export AWS_DEFAULT_REGION="$B2_REGION"
export AWS_EC2_METADATA_DISABLED=true

echo "Creating PostgreSQL custom-format dump..."
pg_dump --format=custom --no-owner --no-acl --file="$DUMP" "$DATABASE_URL"
test -s "$DUMP"

echo "Checking dump structure..."
pg_restore --list "$DUMP" >/dev/null

echo "Uploading backup to private Backblaze B2 with SSE-B2 AES-256..."
aws s3 cp "$DUMP" "s3://$B2_BUCKET/$KEY" --endpoint-url "$ENDPOINT" --no-progress

echo "Verifying uploaded object, size, and server-side encryption..."
HEAD_JSON="$(aws s3api head-object --bucket "$B2_BUCKET" --key "$KEY" --endpoint-url "$ENDPOINT" --output json)"
REMOTE_SIZE="$(printf '%s' "$HEAD_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("ContentLength", ""))')"
REMOTE_ENCRYPTION="$(printf '%s' "$HEAD_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("ServerSideEncryption", ""))')"
LOCAL_SIZE="$(stat -c '%s' "$DUMP")"

test "$REMOTE_SIZE" = "$LOCAL_SIZE"
test "$REMOTE_ENCRYPTION" = "AES256"

echo "SUCCESS: PostgreSQL dump uploaded and verified in Backblaze B2."
echo "Object: s3://$B2_BUCKET/$KEY"
echo "Size: $REMOTE_SIZE bytes; encryption: $REMOTE_ENCRYPTION (SSE-B2 AES-256)"
 \\t\\r\\n']*}"}"
  value="${value%"${value##*[!
command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v aws >/dev/null

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASENAME="ilovemeow-postgres-$STAMP"
DUMP="$WORK_DIR/$BASENAME.dump"
ENDPOINT="https://s3.$B2_REGION.backblazeb2.com"
KEY="${BACKUP_PREFIX:-postgres}/$BASENAME.dump"

export AWS_ACCESS_KEY_ID="$B2_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
export AWS_DEFAULT_REGION="$B2_REGION"
export AWS_EC2_METADATA_DISABLED=true

echo "Creating PostgreSQL custom-format dump..."
pg_dump --format=custom --no-owner --no-acl --file="$DUMP" "$DATABASE_URL"
test -s "$DUMP"

echo "Checking dump structure..."
pg_restore --list "$DUMP" >/dev/null

echo "Uploading backup to private Backblaze B2 with SSE-B2 AES-256..."
aws s3 cp "$DUMP" "s3://$B2_BUCKET/$KEY" --endpoint-url "$ENDPOINT" --no-progress

echo "Verifying uploaded object, size, and server-side encryption..."
HEAD_JSON="$(aws s3api head-object --bucket "$B2_BUCKET" --key "$KEY" --endpoint-url "$ENDPOINT" --output json)"
REMOTE_SIZE="$(printf '%s' "$HEAD_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("ContentLength", ""))')"
REMOTE_ENCRYPTION="$(printf '%s' "$HEAD_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("ServerSideEncryption", ""))')"
LOCAL_SIZE="$(stat -c '%s' "$DUMP")"

test "$REMOTE_SIZE" = "$LOCAL_SIZE"
test "$REMOTE_ENCRYPTION" = "AES256"

echo "SUCCESS: PostgreSQL dump uploaded and verified in Backblaze B2."
echo "Object: s3://$B2_BUCKET/$KEY"
echo "Size: $REMOTE_SIZE bytes; encryption: $REMOTE_ENCRYPTION (SSE-B2 AES-256)"
 \\t\\r\\n']}"}"
  printf '%s' "$value"
}

DATABASE_URL="$(trim_outer_whitespace "$DATABASE_URL")"
B2_KEY_ID="$(trim_outer_whitespace "$B2_KEY_ID")"
B2_APPLICATION_KEY="$(trim_outer_whitespace "$B2_APPLICATION_KEY")"
B2_BUCKET="$(trim_outer_whitespace "$B2_BUCKET")"
B2_REGION="$(trim_outer_whitespace "$B2_REGION")"

# Fail clearly if a secret contains internal whitespace/control characters.
if [[ "$B2_KEY_ID" =~ [[:space:]] || "$B2_APPLICATION_KEY" =~ [[:space:]] ]]; then
  echo "ERROR: Backblaze credential secret contains internal whitespace. Re-save it without spaces or line breaks."
  exit 1
fi

command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v aws >/dev/null

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASENAME="ilovemeow-postgres-$STAMP"
DUMP="$WORK_DIR/$BASENAME.dump"
ENDPOINT="https://s3.$B2_REGION.backblazeb2.com"
KEY="${BACKUP_PREFIX:-postgres}/$BASENAME.dump"

export AWS_ACCESS_KEY_ID="$B2_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
export AWS_DEFAULT_REGION="$B2_REGION"
export AWS_EC2_METADATA_DISABLED=true

echo "Creating PostgreSQL custom-format dump..."
pg_dump --format=custom --no-owner --no-acl --file="$DUMP" "$DATABASE_URL"
test -s "$DUMP"

echo "Checking dump structure..."
pg_restore --list "$DUMP" >/dev/null

echo "Uploading backup to private Backblaze B2 with SSE-B2 AES-256..."
aws s3 cp "$DUMP" "s3://$B2_BUCKET/$KEY" --endpoint-url "$ENDPOINT" --no-progress

echo "Verifying uploaded object, size, and server-side encryption..."
HEAD_JSON="$(aws s3api head-object --bucket "$B2_BUCKET" --key "$KEY" --endpoint-url "$ENDPOINT" --output json)"
REMOTE_SIZE="$(printf '%s' "$HEAD_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("ContentLength", ""))')"
REMOTE_ENCRYPTION="$(printf '%s' "$HEAD_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("ServerSideEncryption", ""))')"
LOCAL_SIZE="$(stat -c '%s' "$DUMP")"

test "$REMOTE_SIZE" = "$LOCAL_SIZE"
test "$REMOTE_ENCRYPTION" = "AES256"

echo "SUCCESS: PostgreSQL dump uploaded and verified in Backblaze B2."
echo "Object: s3://$B2_BUCKET/$KEY"
echo "Size: $REMOTE_SIZE bytes; encryption: $REMOTE_ENCRYPTION (SSE-B2 AES-256)"
