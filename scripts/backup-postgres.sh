#!/usr/bin/env bash
# Encrypted, off-site PostgreSQL backup for I Love Meow (Neon).
# Requires pg_dump, pg_restore, age, and AWS CLI (S3-compatible).
set -Eeuo pipefail
umask 077

: "${DATABASE_URL:?Set DATABASE_URL to a read-only Neon backup-role connection string}"
: "${BACKUP_AGE_RECIPIENT:?Set BACKUP_AGE_RECIPIENT to the age public recipient}"
: "${BACKUP_AGE_IDENTITY:?Set BACKUP_AGE_IDENTITY to the matching age private identity}"
: "${R2_ACCOUNT_ID:?Set R2_ACCOUNT_ID}"
: "${R2_ACCESS_KEY_ID:?Set R2_ACCESS_KEY_ID}"
: "${R2_SECRET_ACCESS_KEY:?Set R2_SECRET_ACCESS_KEY}"
: "${R2_BUCKET:?Set R2_BUCKET}"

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
ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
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

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=auto
export AWS_EC2_METADATA_DISABLED=true

echo "Uploading encrypted backup to independent object storage..."
aws s3 cp "$ENCRYPTED" "s3://$R2_BUCKET/$KEY" --endpoint-url "$ENDPOINT" --no-progress
aws s3api head-object --bucket "$R2_BUCKET" --key "$KEY" --endpoint-url "$ENDPOINT" >/dev/null

echo "SUCCESS: encrypted backup uploaded and object existence verified: s3://$R2_BUCKET/$KEY"
