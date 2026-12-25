# Luxauto reference backend

[![CI](https://github.com/UncleLeggs/vehicle-catalogue-api/actions/workflows/ci.yml/badge.svg)](https://github.com/UncleLeggs/vehicle-catalogue-api/actions/workflows/ci.yml)

A small, production-shaped backend for a Luxauto-style vehicle marketplace,
built as a companion to the crawler in the parent repo. It exists to show two
things concretely:

1. **Optimized queries** — a Postgres schema and index set where every index has
   a query that uses it, keyset pagination on the hot path, and `EXPLAIN ANALYZE`
   output to back the claims.
2. **The security fixes** for the issues the crawler surfaced in
   [`../SECURITY.md`](../SECURITY.md) — each finding (F-1 … F-5) mapped to a
   concrete control in this codebase.

It serves the same catalogue the crawler collected (19,387 listings), so the
query plans below are measured on realistic data, not a toy table.

**Stack:** TypeScript on Node 24 (native type-stripping, no build step) ·
Fastify 5 · PostgreSQL · `@fastify/helmet` · `@fastify/rate-limit`. Runtime
dependencies are deliberately few.

---

## Quickstart

### Docker (one command)

```bash
docker compose up --build
# API on http://localhost:8080, Postgres on localhost:5433
curl 'http://localhost:8080/v1/listings?make=BMW&sort=price_desc&limit=3'
```

Compose brings up Postgres, applies the schema and indexes, seeds the committed
**synthetic** sample, and starts the API.

### Local Postgres

```bash
cp .env.example .env            # defaults suit a local Homebrew Postgres
createdb luxauto
npm install
npm run db:migrate              # versioned migrations (tables + indexes)
npm run db:seed                 # loads ./sample-data (synthetic) by default
npm start                       # http://localhost:8080  (API docs at /docs)

# To load the full crawl instead of the sample:
SEED_DIR=../data npm run db:seed
```

### Verify it

```bash
npm run check         # eslint + typecheck + unit & integration tests
npm run db:explain    # EXPLAIN ANALYZE for the key queries
```

CI runs the same gate (plus the web client's typecheck/build and a Docker image
build) on every push and PR — see
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

> **Serving the web client.** In production the backend also serves the built
> React client ([`../web`](../web)) at `/` via `@fastify/static` — the showcase
> landing page. It looks for `web/dist` (override with `WEB_DIR`); when the
> client hasn't been built (backend-only dev/CI), `/` returns a short hint
> pointing at `/docs` instead. The JSON API stays locked down; CSP is relaxed
> only for `/` and `/docs`.

---

## Deploy a live demo

The repo ships a Render Blueprint ([`../render.yaml`](../render.yaml)) for a
one-click deploy:

1. On [Render](https://render.com): **New → Blueprint**, connect this repo.
2. Render builds the root multi-stage [`../Dockerfile`](../Dockerfile) (which
   compiles the React client and runs the API that serves it), provisions a free
   managed Postgres, runs the migrations, and seeds the **synthetic** sample.
3. Open the service URL — `/` serves the **React catalogue UI**; the interactive
   **Swagger UI** is at `/docs`, so a reviewer can browse the demo and run live
   queries immediately.

The public demo deliberately serves **only synthetic data** — a public endpoint
exposing real scraped dealer phone numbers would recreate the F-1 problem this
project is about. Free-tier caveats: the service sleeps after ~15 min idle
(~30s cold start) and the free database expires after 30 days.

**Alternatives:** the root `Dockerfile` is a standard multi-stage build, so it
also runs on Fly.io (`fly launch` + a Fly Postgres) or Google Cloud Run (with a
Neon/Supabase Postgres) — anywhere that runs a container and hands it a
`DATABASE_URL` (set `HOST=0.0.0.0` so it binds the published port).

---

## API

All reads are public and cacheable. Every parameter is schema-validated;
anything malformed gets `400 {"error":"Invalid query parameters"}`.

| Method & path | Purpose |
|---|---|
| `GET /health`, `GET /ready` | Liveness; readiness (DB round-trip) |
| `GET /v1/listings` | Search + filters + sort + pagination |
| `GET /v1/listings/count` | Total for the current filters |
| `GET /v1/listings/facets` | Facet counts (make / fuel / transaction) |
| `GET /v1/listings/:id` | Full detail — **no contact data** |
| `GET /v1/listings/:id/contact` | The only path to contact data; strictly rate-limited |
| `GET /v1/makes` | Makes with counts; `?make=` returns that make's models |
| `GET /docs`, `GET /openapi.json` | Swagger UI + the OpenAPI 3 spec, generated from the route schemas |

**Filters:** `q` (free text), `make`, `model`, `fuel`, `gearbox`, `vehicleType`,
`transaction`, `priceMin/Max`, `yearMin/Max`, `mileageMax`, `powerMin`,
`options` (comma-separated, must-have-all).
**Sort:** `recent` (default, keyset-paginated via `cursor`), `price_asc`,
`price_desc`, `mileage_asc`, `year_desc` (offset-paginated via `page`).

---

## Optimized queries

Every index in [`sql/02_indexes.sql`](sql/02_indexes.sql) names the query it
serves. Highlights, measured on the full 19k-row table (`npm run db:explain`):

### Keyset pagination beats deep `OFFSET`

The default feed pages with a `(published_at, id)` cursor against a partial
composite index, instead of `OFFSET`. Paging stays flat no matter how deep:

| Query | Time | Buffers | Rows scanned |
|---|---|---|---|
| Recent feed, first page (keyset) | **0.08 ms** | 3 | 24 |
| Recent feed, deep page (keyset cursor) | **0.05 ms** | 3 | 24 |
| Same depth via `OFFSET 10000` | 3.3 ms | 52 | 10,024 |

`OFFSET` must walk and discard every skipped row (10,024 here); the keyset
comparison jumps straight to the cursor using the index order. At page 500 the
gap is dramatic — this is why the hot path is keyset and offset is capped.

### The right index for each access pattern

- **`make` + price range** → `idx_listing_make_price` (partial composite):
  Index Scan, **0.26 ms**.
- **`options @> ARRAY[...]`** (has-all-of) → GIN on `options`: Bitmap Index
  Scan, **0.82 ms** when selective. (For very common options the planner
  correctly prefers a seq scan — low selectivity, not a missing index.)
- **Free text `?q=`** → GIN on a generated `tsvector` column: Bitmap Index Scan,
  **0.87 ms**.
- **Facet counts** → single pass with `FILTER` aggregates over an Index-Only
  Scan, **4.6 ms** for the whole catalogue; cached 60s.

All indexes are **partial** on `status = 'Active'` so the dead/sold rows never
bloat them, and the generated `tsvector` is `STORED` so reads never recompute it.

---

## Security — fixes for `../SECURITY.md`

| Finding | Fix in this codebase |
|---|---|
| **F-1** Private sellers' numbers bulk-harvestable | Contact data is in **no** list or detail payload. The rate-limited reveal endpoint is the only exit (see *Contact model* below). The schema `CHECK` and the seeder both forbid storing private contact at all. `src/mappers.ts`, `src/routes/listing.ts`, `migrations/0001_schema.sql`. |
| **F-2** Unauthenticated APIs ease extraction | Strict JSON-Schema validation on every param (`additionalProperties:false`), fully parameterized SQL (no injection), and a lean list projection that fetches no PII and no oversized fields. Asserted in tests. |
| **F-3** No rate limiting | Per-IP limit globally (120/min), tightened on the contact reveal (10/min) → `429`. `src/app.ts`, `src/security.ts`. |
| **F-4** `X-Powered-By` disclosure | Never sent; asserted absent in tests. |
| **F-5** Cookie flags + positive controls | HSTS (2y, preload), CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy on every response; any cookie is `Secure` + `HttpOnly` + `SameSite`. Mirrors the good headers prod already sends. |

The `test/api.test.ts` suite checks each of these behaviours, not just that the
code exists.

### Contact model

A phone number in the response hidden behind a client-side "show number" toggle
fixes nothing — a harvester reads the body and never clicks. So contact is in no
payload and the reveal is a separate, gateable request (`GET
/v1/listings/:id/contact`), rate-limited and never cached. It is tiered:

- **Dealers** → their business number directly (public shopfront info).
- **Private sellers** → never a raw number. Two channels are offered:
  - **Free in-app relay** (default, implemented): `POST
    /v1/listings/:id/contact/message` — the buyer messages through the platform;
    neither number is exposed. Near-zero cost.
  - **Call/SMS masking proxy** (opt-in, *modeled only*): a rotatable proxy
    number via a telephony provider. Shown in the API as `available:false,
    modeled:true` with its rationale — provisioning it carries number-pool
    rental + per-use fees + carrier KYC, which a portfolio demo shouldn't carry.

See [`../SECURITY.md`](../SECURITY.md) F-1 for the full reasoning.

---

## Data & privacy

- The committed `sample-data/` is **fully synthetic** (`scripts/make-sample.ts`)
  — fabricated ids, prices, and dealer contacts. Nothing real is committed.
- The real crawl (`../data/`) is git-ignored, as in the parent repo; point
  `SEED_DIR` at it to run against the full catalogue locally.
- The seeder sanitizes out-of-range numeric values to `NULL` and reports the
  count, so bad upstream data is visible rather than silently truncated.

---

## Project layout

```
server/
  migrations/ 0001_schema.sql, 0002_indexes.sql, 0003_relay.sql  -- forward-only, tracked in schema_migrations
  src/
    config.ts db.ts coerce.ts                 -- env config, pg pool, pure coercion helpers
    app.ts server.ts                          -- app wiring, security + OpenAPI, serves web/dist
    security.ts schemas.ts mappers.ts         -- headers, validation, DTO projection
    responses.ts                              -- response schemas (OpenAPI; serializer-safe)
    repo/listings.repo.ts                     -- all SQL (keyset, facets, filters)
    routes/                                   -- health, search, listing, makes
  scripts/    migrate.ts seed.ts explain.ts make-sample.ts
  test/       unit.test.ts  api.test.ts       -- pure units + Fastify-inject integration
  eslint.config.js  docker-compose.yml
```

The DTO mappers (`mappers.ts`) and `responses.ts` are both annotated against the
shared contract in [`../shared`](../shared), the same types the web client uses.
The container image is the repo-root multi-stage [`../Dockerfile`](../Dockerfile)
(it builds the web client, then runs this API serving it).

CI (`../.github/workflows/ci.yml`) lints, typechecks, migrates, seeds and tests
both the crawler and this backend against a real Postgres service, typechecks and
builds the web client, and builds the Docker image.

## Known limitations / next steps

- Offset sorts are capped (`page ≤ 500`); production would extend keyset to every
  sort key, or add a search index (OpenSearch) once facet/sort combinations grow.
- Facet caching is in-process; a multi-instance deployment would move it to Redis
  and add `ETag`/conditional requests.
- No auth — the catalogue is public by design (F-2). A write side (seller
  dashboards) would add authn/authz and per-account rate limits.
- Reads would sit behind the same CDN as prod; `Cache-Control` is already set for it.
