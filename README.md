# Luxauto — vehicle-catalogue crawler + reference API

[![CI](https://github.com/UncleLeggs/vehicle-catalogue-api/actions/workflows/ci.yml/badge.svg)](https://github.com/UncleLeggs/vehicle-catalogue-api/actions/workflows/ci.yml)

**Live demo → https://luxauto-api.onrender.com/** — the reference API serving a
React catalogue UI at `/`, interactive API docs at `/docs`, and a JSON API under
`/v1`. All data is **synthetic**. *(Free tier: the first request after idle wakes
in ~30 s.)*

This repository is two pieces: a zero-dependency **crawler** for
[luxauto.lu](https://www.luxauto.lu) (documented first, below), and a
**reference backend** — a Fastify + PostgreSQL API typed end-to-end to a React
client — that models how such a catalogue would be served. What the reference
app demonstrates (see the **Reference app** section below):

- **Keyset (cursor) pagination** on `(published_at, id)`, with composite / partial
  / trigram indexes for faceted search that stays fast as the table grows.
- **End-to-end type safety** — a single shared contract (`@luxauto/shared`) typed
  across both the API and the React client, erased at runtime.
- **Privacy-minimising contact flow** — seller numbers never appear in catalogue
  payloads; they are revealed only through a dedicated, rate-limited endpoint.
  See **[SECURITY.md](./SECURITY.md)** for the full safety posture.

---

Collects every vehicle listing on [luxauto.lu](https://www.luxauto.lu) — a
Luxembourg / Greater-Region vehicle marketplace — across all vehicle types and
exports a clean **XLSX** workbook, with the raw **JSONL** kept as the machine-readable source.

**TypeScript, run directly by Node's native type stripping (Node ≥ 22.6).**
No runtime dependencies; `typescript` and `@types/node` are dev-only (type
checking). The `.xlsx` and its ZIP container are written by hand from
`node:zlib`, so a produced spreadsheet carries no third-party code either.

> Built as a backend take-home. The emphasis is correctness against the *real*
> site, resumability, type-safety, and treating a third party's site and its
> users' data responsibly. See **[SECURITY.md](./SECURITY.md)** for a security
> findings report on the target and the crawler's own safety posture.

## Quick start

```bash
npm install                                 # dev-only: typescript + @types/node
npm run check                               # tsc --noEmit  &&  node --test

node src/cli.ts types                       # what exists on the site, and how big
node src/cli.ts crawl --type caravane       # one small type, end to end (~1 min)
node src/cli.ts crawl                        # everything (~2.5h, mostly the 17k cars)
node src/cli.ts crawl --type voiture --locale en --limit 100
node src/cli.ts export                       # rebuild XLSX from stored JSONL
node src/cli.ts stats                        # what is on disk
```

On Node 22.6–23.5, prefix with `node --experimental-strip-types`; it is the
default from Node 23.6 / 24+. Flags: `--type t[,t]` · `--max-pages N` ·
`--limit N` · `--no-details` · `--out DIR` · `--locale fr|en|de|pt` ·
`--transaction sale|leasing|rent` · `--concurrency N` · `--delay MS`. Every
default is also an env var (`LUXAUTO_*`, see `src/config.ts`).

## How it works

1. **Discover** — the search results page carries a schema.org `ItemList` with
   the total count and 20 listing URLs per page, so page 1 reveals the page
   count before fetching anything. The discovered URL list is saved after every
   page, so discovery is resumable.
2. **Fetch details** — one request per listing. The detail page is a Next.js
   **RSC flight payload**; a complete `listing` object (vehicle, price, seller,
   images, full description) is embedded in it, so a single request yields both
   summary and detail. That is what makes this site ~1 request/listing instead
   of two. `src/parse/rsc.ts` explains the payload's sharp edges.
3. **Export** — records are appended to JSONL the moment they are parsed (a run
   killed at hour three keeps everything so far); XLSX is derived from
   the JSONL at the end. Column order is fixed in `src/fields.ts`, not inferred
   from the first row.

## Reconciling with the live site (Dec 2026)

The site's structure differed from first assumptions; these were verified
against the live site and its sitemaps and are baked into the code:

- **Both the transaction and the vehicle-type URL segments are localised**, not
  just the transaction. `voiture` → `car` / `auto` / `carro`, and the German
  "sale" word is **`kaufen`, not `verkauf`** (the earlier assumption 404'd the
  entire German crawl). Full map in `src/config.ts`, sourced from
  `sitemaps/sitemap-models-<locale>.xml`.
- **The `ItemList` URLs are non-canonical** (a mixed `/fr/sale/voiture/…`
  form). Detail URLs are rebuilt to the canonical `/<locale>/<type>/<slug>`,
  which resolves 200 directly in every locale instead of via a redirect.
- **The type list was wrong/incomplete.** Live types now include `pneu` (815),
  `velo` (89), `buggy` (43), `camping_car` (34), `tracteur` (13) and more.
  Parts (`pneu`, `accessoire*`) are reachable but excluded from the default
  crawl because they are not vehicle-shaped records. See `src/types.ts`.

## Project layout

```
src/
  cli.ts            command parsing (strict; a bad flag is fatal, not NaN)
  config.ts         knobs + the locale × transaction × type segment maps
  http.ts           rate-limited fetch; tells "gone" (404/410) from "retry"
  crawl.ts          discover → fetch details → export, each phase resumable
  store.ts          JSONL working store (resumable) + URL list
  types.ts          the real vehicle types, and how to build a search URL
  parse/            rsc.ts (flight payload), search.ts (SRP), detail.ts (record)
  normalize.ts      absent = null, never '' or 0; price/date/HTML cleanup
  fields.ts         the 39-column record shape + ListingRecord type
  export/           csv.ts, xlsx.ts, zip.ts, index.ts
test/               node:test suite (XLSX/ZIP correctness, injection defenses)
tsconfig.json       strict; noEmit (checked, not compiled — Node runs the .ts)
server/             reference backend — Fastify + PostgreSQL (see below)
web/                reference web client — React + Vite (see below)
shared/             @luxauto/shared — the API contract (types only)
Dockerfile          multi-stage: builds the web client, runs the API serving both
render.yaml         one-click deploy (Render Blueprint)
```

## Reference app (`server/` + `web/` + `shared/`)

Beyond the crawler, the repo carries a small **reference implementation** of the
marketplace this data belongs to — a three-package monorepo wired by one typed
contract:

- **`server/`** — a Fastify + PostgreSQL backend serving the catalogue with
  optimized, index-backed queries (keyset pagination, GIN/trigram/full-text
  indexes, `EXPLAIN ANALYZE` evidence) and the hardening recommended in
  [`SECURITY.md`](SECURITY.md): contact-data minimisation, a dedicated
  rate-limited reveal endpoint, strict input validation, parameterised SQL and
  the full security-header set. OpenAPI docs at `/docs`.
  See [`server/README.md`](server/README.md).
- **`web/`** — a React + Vite client (typed search, facet sidebar, keyset
  "load more", and the privacy-preserving contact flow) that the backend serves
  at `/`. See [`web/README.md`](web/README.md).
- **`shared/`** — `@luxauto/shared`, a **types-only** package holding the API
  contract. The server annotates its DTO mappers with these types and the client
  types its fetch layer with the same ones, so a change to any response shape is
  a compile error on **both** sides rather than a runtime surprise. Types only,
  so the server imports them with `import type` (erased at run time).
- **`laravel-sketch/`** — the contact-privacy slice re-expressed in idiomatic
  **Laravel 11 / PHP 8.3**, mapping the same F-1 decisions onto the framework
  Luxauto runs. A focused learning artifact (syntax-linted, not a booted app),
  honestly framed. See [`laravel-sketch/README.md`](laravel-sketch/README.md).

```bash
# Local dev: API on :8080, web on :5173 (Vite proxies API calls through).
cd server && npm install && npm run db:migrate && npm run db:sample && npm run dev
cd web    && npm install && npm run dev

# Production shape: one container builds the client and serves it from the API.
docker build -t luxauto . && docker run -p 8080:8080 -e HOST=0.0.0.0 \
  -e DATABASE_URL=postgres://… luxauto     # UI + API + /docs all on :8080
```

One-click deploy (Render Blueprint, synthetic sample only): see
[`render.yaml`](render.yaml) and the deploy notes in
[`server/README.md`](server/README.md).
