# I Love Meow — data protection and recovery runbook

This document describes the minimum safe handling of production community data.

## Data that must be protected

The Neon PostgreSQL production database is the source of truth for application records: accounts, cats, posts, comments, reactions, follows, game progress, achievements, and Mochi state. Uploaded image objects are stored separately by Cloudinary; a PostgreSQL restore does not restore deleted Cloudinary objects.

Never store production data in the Render container filesystem, a Git commit, a test database, or an unverified local backup.

## Backup layers

1. **Neon point-in-time history:** useful for very recent mistakes. On the Neon Free plan, the history window is limited to 6 hours. It is not a long-term backup.
2. **Independent encrypted backup:** the GitHub Actions workflow `.github/workflows/postgres-backup.yml` runs daily at 02:00 IST and can also be started manually. It creates a PostgreSQL custom-format dump, validates it, encrypts it with age, uploads it to a separate Cloudflare R2 bucket, and checks that the object exists.
3. **Retention:** configure the R2 bucket lifecycle to expire backup objects after 30 days. Do not configure lifecycle deletion until at least one successful backup and restore test have been completed.

The automated backup workflow is not active until all required GitHub Actions secrets have been configured. A green workflow run is required before claiming backup protection is operational.

## Required GitHub Actions secrets

- `NEON_BACKUP_DATABASE_URL`: connection string for a dedicated read-only PostgreSQL backup role on the production Neon database. Do not use the application's owner/admin role if a restricted role can perform the dump.
- `BACKUP_AGE_RECIPIENT`: age public recipient used to encrypt backups.
- `BACKUP_AGE_IDENTITY`: matching age private identity used by the workflow to verify decryption. Store a separate offline copy securely; losing it makes backups unreadable.
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`

Use an R2 token restricted to object read/write access for this one backup bucket. Never commit or paste secret values into issues, PRs, source code, or chat.

## Recovery procedure — never overwrite production first

1. Stop and assess the incident. Record the approximate time the loss or corruption began.
2. If the incident is recent and within Neon's history window, use Neon's historical query/branch tools to inspect the state before considering an in-place restore. A production restore overwrites the selected branch's data and schema.
3. For an R2 backup, download the encrypted object to a trusted machine, decrypt it using the offline age identity, and validate it with `pg_restore --list`.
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

This runbook and backup workflow are being added through a draft pull request. Backup automation is **not yet operational** until the R2 bucket, GitHub secrets, successful manual backup, and isolated restore test are complete.
