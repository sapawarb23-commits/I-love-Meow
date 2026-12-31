
# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# I Love Meow — production image
#
# Multi-stage build:
#   1. "deps"    installs production dependencies
#   2. "runtime" copies app source + deps into a slim, non-root final image
#
# PostgreSQL is hosted by Neon. The DATABASE_URL environment variable is
# supplied by the hosting platform; no database files are stored in this image.
# ---------------------------------------------------------------------------

ARG NODE_VERSION=22.11-alpine

# ---------- deps ----------
FROM node:${NODE_VERSION} AS deps
WORKDIR /app

RUN apk add --no-cache python3 make g++

# Copy both package files so npm ci uses the committed lockfile.
COPY package.json package-lock.json ./

# Install production dependencies using the lockfile.
RUN npm ci --omit=dev --no-audit --no-fund

# ---------- runtime ----------
FROM node:${NODE_VERSION} AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000

RUN mkdir -p /app/data && chown -R node:node /app

COPY --chown=node:node --from=deps /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node server.js db.js auth.js validate.js security.js games.js breeds.js virtualCat.js pawfind.js pawfind-email.js ./
COPY --chown=node:node health.js logger.js metrics.js redis.js rateLimit.js sentry.js cloudinary.js ./
COPY --chown=node:node public ./public

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
