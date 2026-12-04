# Luxauto web client (`@luxauto/web`)

A small **React + Vite + TypeScript** client for the reference backend. It's the
showcase UI: search, a facet sidebar, keyset "load more", a detail view, and the
privacy-preserving contact flow — all typed against the same contract the
backend is checked against.

## Typed end-to-end

Every API call is annotated with a type from
[`@luxauto/shared`](../shared) — the exact types the server's response mappers
are checked against. The import is type-only, so it's erased at build time and
the bundle carries no runtime dependency on the shared package:

```ts
import type { SearchResponse, ListingDetail, ContactResponse } from '@luxauto/shared';
```

Change a response shape in the shared contract and both the server's mappers and
this client stop compiling until they're updated — the two can't drift.

## The contact flow is the security model, made visible

Contact details are **never** part of a list or detail payload. The UI fetches
them only when the buyer clicks *Show contact*, from the backend's dedicated,
rate-limited reveal endpoint — mirroring SECURITY.md F-1. A dealer reveals a
direct business number; a private seller never reveals a number at all, only a
free in-app relay (buyer sends a message) plus a *modeled* masking-proxy channel
(shown, not provisioned). No scraped image URLs are ever loaded — thumbnails are
CSS-only placeholders, which keeps the served page's `img-src` tight.

## Develop

```bash
npm install          # links @luxauto/shared via file:../shared
npm run dev          # Vite on :5173, proxies /v1,/docs,/openapi.json → :8080
```

Run the backend separately (`cd ../server && npm run dev`). The dev server
proxies API paths to it, so the browser talks to a single origin.

Point the proxy elsewhere with `VITE_API_ORIGIN` (default `http://localhost:8080`).

## Build

```bash
npm run typecheck    # tsc --noEmit (strict)
npm run build        # → dist/, which the backend serves at / via @fastify/static
```

In production there's no proxy and no separate web server: the backend serves
`web/dist` at `/` (see the `Dockerfile` at the repo root), so all API paths are
already same-origin.

## Layout

```
src/
  api.ts            typed fetch client (imports @luxauto/shared types)
  format.ts         display helpers (currency, km, placeholder hues)
  App.tsx           search state, debounced query, keyset/offset "load more"
  components/
    SearchControls.tsx   query + price/year + sort
    FacetSidebar.tsx     make / fuel / transaction facet counts
    ListingCard.tsx      a result card
    Thumb.tsx            CSS-only placeholder "photo" (no network I/O)
    DetailModal.tsx      full detail; lazily reveals contact
    ContactPanel.tsx     dealer number vs. private relay + modeled proxy
```
