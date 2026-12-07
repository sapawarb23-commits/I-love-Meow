#!/usr/bin/env bash
# Encrypted, off-site PostgreSQL backup for I Love Meow (Neon) to Backblaze B2.
# Requires pg_dump, pg_restore, age, and AWS CLI.
set -Eeuo pipefail
umask 077

: "${DATABASE_URL:?Set DATABASE_URL to a read-only Neon backup-role connection string}"
: "${BACKUP_AGE_RECIPIENT:?Set BACKUP_AGE_RECIPIENT to the age public recipient}"
: "${BACKUP_AGE_IDENTITY:?Set BACKUP_AGE_IDENTITY to the matching age private identity}"
: "${B2_KEY_ID:?Set B2_KEY_ID to a bucket-restricted Backblaze application key ID}"
: "${B2_APPLICATION_KEY:?Set B2_APPLICATION_KEY to the matching Backblaze application key}"
: "${B2_BUCKET:?Set B2_BUCKET to the private backup bucket}"
: "${B2_REGION:?Set B2_REGION to the bucket region, e.g. us-west-004}"

command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v age >/dev/null
command -v aws >/dev/null

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASENAME="ilovemeow-postgres-$STAMP"
DUMP="$WORK_DIR/$BASENAME.dump"
ENCRYPTED="$WORK_DIR/$BASENAME.dump.age"
IDENTITY="$WORK_DIR/age-identity.txt"
ENDPOINT="https://s3.$B2_REGION.backblazeb2.com"
KEY="${BACKUP_PREFIX:-postgres}/$BASENAME.dump.age"

printf '%s\n' "$BACKUP_AGE_IDENTITY" > "$IDENTITY"
chmod 600 "$IDENTITY"

echo "Creating PostgreSQL custom-format dump..."
pg_dump --format=custom --no-owner --no-acl --file="$DUMP" "$DATABASE_URL"
test -s "$DUMP"

echo "Checking dump structure..."
pg_restore --list "$DUMP" >/dev/null

echo "Encrypting backup..."
age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$ENCRYPTED" "$DUMP"
test -s "$ENCRYPTED"

echo "Verifying encrypted backup can be decrypted and read..."
age --decrypt --identity "$IDENTITY" "$ENCRYPTED" > "$WORK_DIR/verify.dump"
pg_restore --list "$WORK_DIR/verify.dump" >/dev/null

export AWS_ACCESS_KEY_ID="$B2_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
export AWS_DEFAULT_REGION="$B2_REGION"
export AWS_EC2_METADATA_DISABLED=true

echo "Uploading encrypted backup to Backblaze B2..."
aws s3 cp "$ENCRYPTED" "s3://$B2_BUCKET/$KEY" --endpoint-url "$ENDPOINT" --no-progress
aws s3api head-object --bucket "$B2_BUCKET" --key "$KEY" --endpoint-url "$ENDPOINT" >/dev/null

echo "SUCCESS: encrypted backup uploaded and object existence verified in Backblaze B2: s3://$B2_BUCKET/$KEY"
