# Monorepo image: build the React client, then run the API that serves both the
# JSON API and that built client. Build context is the repo root so the shared
# types package (a file: dependency of both workspaces) is available.

# ---- Stage 1: build the web client -------------------------------------------
FROM node:24-alpine AS web
WORKDIR /app
# @luxauto/shared is a file:../shared dependency of the web app.
COPY shared/ ./shared/
COPY web/package.json web/package-lock.json* ./web/
WORKDIR /app/web
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build          # -> /app/web/dist

# ---- Stage 2: runtime --------------------------------------------------------
# Node 24 runs the TypeScript sources directly via native type-stripping, so the
# server needs no build step; only the web client is prebuilt (above).
FROM node:24-alpine AS runtime
WORKDIR /app

# shared is a file: dependency of the server too (type-only at runtime, but npm
# still resolves and links it).
COPY shared/ ./shared/

# Install server deps first for layer caching.
COPY server/package.json server/package-lock.json* ./server/
WORKDIR /app/server
RUN npm ci --omit=dev --no-audit --no-fund

# Server source (incl. the synthetic sample-data used to seed the demo).
COPY server/ ./

# The built client, served at / by @fastify/static (app.ts WEB_DIR default
# resolves to ../../web/dist, i.e. /app/web/dist).
COPY --from=web /app/web/dist /app/web/dist

USER node
ENV NODE_ENV=production
EXPOSE 8080

# Liveness probe using Node's built-in fetch (no curl in the base image).
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Migrate + seed the synthetic sample (idempotent), then start the API. Kept in
# a script so the sequence rides in the image's CMD, not a host command string.
CMD ["sh", "scripts/start.sh"]
