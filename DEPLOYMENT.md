# Deployment guide

I Love Meow is a Node.js web application that uses **PostgreSQL** for persistent application data. A managed PostgreSQL provider such as Neon is recommended. The application requires a TLS-enabled `DATABASE_URL` and a private `SESSION_SECRET`.

## Before deploying

Prepare these values in your hosting provider's environment settings:

- `DATABASE_URL`: PostgreSQL connection URL with `sslmode=require` (or stricter)
- `SESSION_SECRET`: unique, long random secret
- `NODE_ENV=production`
- `PORT`: usually supplied by the hosting platform

Optional integrations:

- `REDIS_URL` for shared rate limiting across multiple instances (otherwise the app uses an in-memory fallback)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` to enable image uploads
- `SENTRY_DSN` for error reporting

Never commit secrets or share production connection strings. Use separate database credentials and preferably a separate database branch for test deployments. Do not point a test service at the production database.

## Render

1. Push the application branch to GitHub.
2. Create a **Web Service** connected to the repository.
3. Select **Docker** as the runtime so Render builds from the repository's `Dockerfile`.
4. Add the required environment variables listed above. Use the Neon connection string for the intended database branch.
5. Set the health check path to `/health/ready` so deployment readiness includes a PostgreSQL connectivity check.
6. Deploy and inspect the logs. Confirm the service reports healthy before directing users to it.

Render terminates HTTPS for its `onrender.com` hostname and for custom domains configured in the service settings. Do not change the production service's database environment until the migration has been separately tested and approved.

## Railway

1. Create a service from the GitHub repository and select the Dockerfile deployment.
2. Add `DATABASE_URL`, `SESSION_SECRET`, and `NODE_ENV=production` to the service variables.
3. Set the health check path to `/health/ready`.
4. Deploy and verify database connectivity in the logs.

## Fly.io

Build and deploy the Docker image using Fly's normal application workflow. Configure the required secrets with `fly secrets set`, including `DATABASE_URL` and `SESSION_SECRET`. Configure the service health check to use `/health/ready`.

## AWS

The container can be deployed to ECS or a single EC2 host. Use a managed PostgreSQL database such as Amazon RDS, keep credentials in AWS Secrets Manager, and set `DATABASE_URL` and `SESSION_SECRET` in the task or host environment. For multiple app instances, use a shared Redis service if consistent rate limiting across instances is required.

## Health endpoints

- `/health` — liveness check; confirms the HTTP process is responding.
- `/health/ready` — readiness check; verifies the PostgreSQL connection.
- `/metrics` — Prometheus metrics endpoint (if the optional metrics dependency is installed).

## Domain and DNS

1. Add the DNS records required by your hosting provider.
2. Add the domain in the hosting provider's custom-domain settings.
3. Wait for DNS verification and HTTPS certificate issuance.
4. Test both the root domain and the `www` hostname if both are configured.

## Production safety checklist

- [ ] Production `DATABASE_URL` points to the intended production database.
- [ ] Test and production services use separate credentials/database branches.
- [ ] `SESSION_SECRET` is long, random, and private.
- [ ] No secrets are committed to Git.
- [ ] `/health/ready` succeeds after deployment.
- [ ] Registration, login, feed reads, and writes have been tested.
- [ ] A database backup/restore strategy is configured with the database provider.
- [ ] Optional image uploads are configured only where intended.
