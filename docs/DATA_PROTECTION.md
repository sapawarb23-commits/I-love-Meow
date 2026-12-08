# I Love Meow — data protection and recovery runbook

This document describes the minimum safe handling of production community data.

## Data that must be protected

The Neon PostgreSQL production database is the source of truth for application records: accounts, cats, posts, comments, reactions, follows, game progress, achievements, and Mochi state. Uploaded image objects are stored separately by Cloudinary; a PostgreSQL restore does not restore deleted Cloudinary objects.

Never store production data in the Render container filesystem, a Git commit, a test database, or an unverified local backup.

## Backup layers

1. **Neon point-in-time history:** useful for very recent mistakes. Treat the available history window as plan-dependent and confirm the current limit in the Neon console; it is not a substitute for independent backups.
2. **Independent off-site backup:** the GitHub Actions workflow `.github/workflows/postgres-backup.yml` is designed to run every 6 hours and can also be started manually after the workflow is merged to the default branch. It creates a PostgreSQL custom-format dump, validates its structure, uploads it over HTTPS to a separate private Backblaze B2 bucket, and verifies the uploaded object's size and SSE-B2 AES-256 encryption metadata.
3. **Encryption:** Backblaze-managed server-side encryption (SSE-B2 with AES-256) encrypts new object data at rest. Backblaze manages the encryption keys, so no separate age key or encryption software is required. The GitHub Actions runner temporarily handles the database dump before upload; the script uses restrictive file permissions and deletes its temporary working directory when it exits.
4. **Retention:** keep all versions initially. Do not configure automatic deletion until at least one successful backup and isolated restore test have been completed. Later, configure a reviewed retention policy of at least 30 days. Object Lock is currently disabled; do not enable it without understanding its retention implications.

The automated backup workflow is disabled by default. It remains safely skipped until the repository Actions variable `BACKUPS_ENABLED` is set to `true`. Only enable it after the B2 bucket and all required GitHub Actions secrets have been configured and the workflow has been merged to the default branch. Then run it manually. A successful upload is not a full restore test.

## Required GitHub Actions secrets

- `NEON_BACKUP_DATABASE_URL`: connection string for a dedicated read-only PostgreSQL backup role on the production Neon database. Do not use the application's owner/admin role if a restricted role can perform the dump.
- `B2_KEY_ID`: Backblaze B2 application key ID, restricted to this one bucket with the minimum read/write permissions required.
- `B2_APPLICATION_KEY`: matching Backblaze application key.
- `B2_BUCKET`: private B2 bucket name.
- `B2_REGION`: bucket region identifier, for this bucket `us-east-005`.

Never commit or paste secret values into issues, PRs, source code, or chat. Do not use Cloudflare credentials or a Cloudflare endpoint.

## Recovery procedure — never overwrite production first

1. Stop and assess the incident. Record the approximate time the loss or corruption began.
2. If the incident is recent and within Neon's available history window, use Neon's historical query/branch tools to inspect the state before considering an in-place restore. A production restore overwrites the selected branch's data and schema.
3. For a B2 backup, download the object over HTTPS to a trusted machine. Backblaze decrypts SSE-B2 data transparently when the authorized application key downloads it. Validate the downloaded dump with `pg_restore --list`.
4. Restore the dump into a **new, isolated Neon recovery branch/database**, never directly into production.
5. Verify table counts and sample records with an application owner. Check foreign keys and confirm Cloudinary image URLs still resolve.
6. Decide which records need recovery. Prefer copying missing records into production using a reviewed, transaction-safe procedure. Do not blindly replace the entire production database with an older dump, because that would discard newer posts and user activity.
7. Keep the recovery branch and original backup until the production result is verified. Record what was restored and when.

## Deployment and migration rules

- Keep Render's production `DATABASE_URL` pointed at the production Neon branch. Never swap it to a test branch during deployment.
- Never run `DROP`, `TRUNCATE`, table rebuilds, or destructive migrations on production as an ordinary deploy step.
- Test schema changes against a separate Neon branch first.
- Take and verify a fresh off-site backup before any migration that changes or removes stored data.
- Prefer additive, backward-compatible schema changes. A code rollback is not a data rollback.
- After each production deploy, verify the health endpoint and perform a read-only check that recent posts and accounts are still present.
- Never assume a successful build or HTTP 200 proves that data is safe.

## Incident response

If production data appears missing:
- Do not reset the database, re-run migrations blindly, or point Render at another database.
- Stop further writes only if continued writes could worsen corruption; otherwise keep the site available.
- Preserve logs and timestamps.
- Inspect Neon history or an isolated recovery branch first.
- Restore selectively after comparing records.

## Current status

This protection change is being prepared in a draft pull request. Backup automation is **not yet operational** until the GitHub secrets are configured, the workflow is merged to the default branch, `BACKUPS_ENABLED` is set to `true`, a manual backup succeeds, and an isolated restore test is completed.
