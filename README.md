# I Love Meow

I Love Meow is a cat-themed social community built with Node.js and a multi-page web frontend. It includes account registration and login, cat profiles, a shared post feed, comments, reactions, follows, games, achievements, and the virtual cat experience.

The application uses **PostgreSQL** for persistent application data. It is designed to work with [Neon](https://neon.tech/) or another PostgreSQL provider.

## Requirements

- Node.js 22.5 or newer
- A PostgreSQL database
- A long, private `SESSION_SECRET`
- Optional: Redis, Cloudinary, and Sentry credentials

## Run locally

1. Install dependencies:

   ```sh
   npm ci
   ```

2. Copy the environment template and edit it:

   ```sh
   cp .env.example .env
   ```

3. Set `DATABASE_URL` to your PostgreSQL connection string. The connection URL must include TLS via `sslmode=require` (or a stricter mode). Set a unique, random `SESSION_SECRET` as well.

4. Start the server:

   ```sh
   npm start
   ```

5. Open [http://localhost:3000](http://localhost:3000).

The database schema is created automatically when the server starts. The application does not create or use a local SQLite database.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string with TLS enabled |
| `SESSION_SECRET` | Yes | Secret used to sign session tokens |
| `NODE_ENV` | Recommended | Set to `production` for deployment |
| `PORT` | No | HTTP port; defaults to `3000` |
| `REDIS_URL` | No | Redis for shared rate limiting; falls back to in-memory storage when unset |
| `CLOUDINARY_CLOUD_NAME` | No | Enables image uploads when all Cloudinary values are configured |
| `CLOUDINARY_API_KEY` | No | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | No | Cloudinary API secret; keep private |
| `SENTRY_DSN` | No | Enables error reporting |

See [`.env.example`](.env.example) for the full list and notes. Never commit a real `.env` file or expose database passwords, session secrets, or API secrets.

## Docker

Build and run the app with Docker Compose:

```sh
cp .env.example .env
# Edit .env and set DATABASE_URL and SESSION_SECRET first.
docker compose up --build app
```

The app container reads `DATABASE_URL` from `.env`; the PostgreSQL database is hosted separately (for example, by Neon). A local container filesystem is not a substitute for a managed persistent database.

## Database and deployment

- **Database:** PostgreSQL, with schema initialization on application startup.
- **Recommended managed database:** Neon PostgreSQL.
- **Health endpoints:** `/health` (liveness) and `/health/ready` (database readiness).
- **Optional services:** Redis for shared rate limiting, Cloudinary for image storage/CDN, and Sentry for error tracking.

For Render deployment, create a Docker web service, configure `DATABASE_URL` and `SESSION_SECRET` in the service environment, and set the health check path to `/health/ready`. Keep production credentials separate from test-service credentials. Do not point a test service at the production database.

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for deployment notes.

## Useful npm scripts

- `npm start` — start the server
- `npm run dev` — start with Node's watch mode
- `npm run docker:build` — build the Docker image
- `npm run docker:up` — start the Docker Compose stack
- `npm run docker:down` — stop the Docker Compose stack

## Project structure

```
server.js       HTTP server and API routes
db.js           PostgreSQL connection, schema, and query helpers
auth.js         Password hashing and session tokens
health.js       Liveness and database readiness endpoints
games.js        Game API and rewards
cloudinary.js   Optional signed image-upload integration
public/         Frontend pages, styles, and browser-side app code
Dockerfile      Multi-stage Docker build
docker-compose.yml
.env.example    Environment variable template
DEPLOYMENT.md   Deployment guide
```

## Important data note

This PostgreSQL setup starts with a fresh schema. It does **not** automatically import data from any previous SQLite database. Do not change the production database connection until the migration has been reviewed, tested, and deliberately deployed.
