# Security findings — luxauto.lu

**Prepared by:** Oleg Maksimov, as part of a backend engineering application.
**Date:** 2026-12-03 · **Target:** `https://www.luxauto.lu` (production).

## Scope & authorisation (read first)

This is a **good-faith, passive review**. Every observation below comes from
reading the HTTP responses a normal browser or the accompanying crawler
already receives — response headers, public pages, public JSON endpoints,
`robots.txt` and the site's own sitemaps.

- **No authorised penetration test was performed.** No authentication, access
  control, injection, IDOR, or business-logic testing was carried out against
  live systems.
- **No exploitation, no payloads, no automated attack traffic.** Where a
  weakness is described, it is described — not demonstrated against the service.
  Example values are redacted.
- Findings are offered for the owner's benefit and should be treated as
  starting points for an **authorised** assessment, then handled via
  **coordinated disclosure**, not published.

Severity uses a light CVSS-style scale (Informational → Low → Medium → High)
and reflects *likely* impact given the passive evidence, not a confirmed one.

## Summary

| # | Finding | Severity | Type |
|---|---------|----------|------|
| F-1 | Private sellers' phone numbers served as structured, bulk-harvestable data | Low–Medium | Privacy / anti-abuse |
| F-2 | Unauthenticated internal JSON APIs ease large-scale data extraction | Low | Data exposure / abuse |
| F-3 | No rate limiting encountered on public endpoints (low-volume only) | Low | Availability / abuse |
| F-4 | Framework disclosure via `X-Powered-By: Next.js` | Informational | Information disclosure |
| F-5 | Locale cookie set without `Secure` / `HttpOnly` | Informational | Hardening |
| — | Positive controls worth keeping | — | See below |

---

## F-1 — Private sellers' phone numbers are served as structured data · Low–Medium

**Observation.** On a private-seller vehicle detail page, the embedded data
payload masks some personal data server-side but not all. For a sample of
private listings the seller `contact` object had the shape:

```jsonc
{
  "email": "hidden",                       // masked server-side  ✓
  "address": { "street": "", "show": false }, // street masked       ✓
  "phone":   { "value": "00352.6XXXXXXXX", "show": true } // full number present
}
```

When a private seller enables "show my phone", their **personal mobile number
is delivered in full as a machine-readable field** on every page load, not as
an image or a reveal-on-click. The site clearly *has* a masking mechanism (it
applies it to email and street), so this is about where the line is drawn.

**Impact.** Structured, unauthenticated delivery makes **bulk harvesting of
private individuals' phone numbers trivial** — the raw material for SMS/call
spam, "fake buyer" fraud, and WhatsApp scams that marketplaces are routinely
targeted with. Under GDPR this is personal data; serving more than the UI needs
sits awkwardly with data-minimisation, even with seller consent to "show" it.

**This may be intentional** (the seller opted in). The finding is that the
*delivery mechanism* maximises harvestability.

**Recommendation.** The number must not be in any response the client receives
until it makes a *separate request the server can gate*. Note what does **not**
work: delivering the number in the payload and hiding it behind a client-side
"show number" toggle. That is the current behaviour, and it fixes nothing — a
harvester reads the response body directly and never runs the UI, so the click
gate only ever applies to legitimate users. The reveal has to be a distinct,
rate-limited server call.

A workable design, tiered by seller type:

- **Professional dealers** — business number is public shopfront info; a simple
  rate-limited reveal endpoint (number absent from list/detail, fetched on
  click) is enough.
- **Private individuals** (the GDPR-sensitive case) — never serve the real
  number. Offer two channels:
  - a **free in-app message relay** (default): the buyer contacts the seller
    through the platform; neither party's number is exposed. Near-zero cost.
  - **opt-in call/SMS masking** via a telephony provider: a rotatable proxy
    number, never the real one. Real but modest cost (number-pool rental +
    per-use fees + carrier KYC), so reserve it for users who choose a phone
    channel.

Add per-IP/session rate limits on every reveal, and consider a short-lived
signed token issued with the detail view (ids are public, so obscurity alone
does not stop enumeration).

> The companion [`server/`](server/README.md) backend implements this: contact
> data is in no list/detail payload; a rate-limited reveal returns a dealer's
> number directly, a private seller a working free relay plus a *modeled*
> (not provisioned) masking-proxy option. The crawler takes the same
> conservative line on the collection side — it **never stores a private
> seller's phone, name, or website**, only a *professional* dealer's business
> contact, and a phone only when `show` is true (`isProfessional()` and the
> privacy block in `src/parse/detail.ts`).

## F-2 — Unauthenticated internal JSON APIs · Low

**Observation.** Endpoints such as `GET /api/makes?vehicleId=…` and
`GET /api/search-total?…` return structured JSON with no authentication. They
back the public catalogue, so the data is public by nature — but they are clean,
unauthenticated, paginatable data taps.

**Impact.** Lowers the cost of wholesale catalogue extraction and competitive
scraping; combined with F-1/F-3, of PII harvesting.

**Recommendation.** This is a reasonable design for public data; make it a
*decision*, not a default. Consider per-IP/token rate limits, and ensure these
endpoints never return fields the public UI does not (they appear not to —
worth asserting in tests). **Positive:** `search-total` **validates input** and
returns `{"error":"Invalid query parameters"}` for a bad `vehicleId` rather than
a stack trace or 500 — the behaviour you want.

## F-3 — No rate limiting encountered on public endpoints · Low

**Observation.** During **polite, low-volume** access (≈2 req/s) no rate
limiting, challenge, or throttling was encountered on search, detail, or API
endpoints. Behaviour at higher volumes was **not** tested (that would be active
load testing, which is out of scope).

**Impact.** Absent limits, scraping and the harvesting in F-1 scale cheaply, and
the site is more exposed to accidental or deliberate request floods. CloudFront
sits in front (good for cache/DDoS absorption) but does not by itself rate-limit
application endpoints.

**Recommendation.** Per-IP and per-session rate limits on detail pages and the
`/api/*` endpoints, with stricter limits on anything that reveals contact data.

## F-4 — Framework disclosure via `X-Powered-By` · Informational

**Observation.** Responses include `X-Powered-By: Next.js`.

**Impact.** Minor; aids an attacker's fingerprinting/version-matching.

**Recommendation.** Drop the header (`poweredByHeader: false` in
`next.config.js`). Low effort, small attack-surface reduction.

## F-5 — Locale cookie without `Secure` / `HttpOnly` · Informational

**Observation.** `Set-Cookie: NEXT_LOCALE=fr; Path=/; SameSite=lax` — no
`Secure`, no `HttpOnly`. The cookie is a non-sensitive UI preference, so impact
is minimal.

**Recommendation.** Add `Secure` (the site is HSTS-preloaded, so it is
HTTPS-only anyway) for consistency, and treat it as the baseline for any
cookie that later carries something sensitive.

---

## Positive controls (worth keeping)

Passive review also shows real care, which a findings report should say plainly:

- **Strong security headers** on pages: `Strict-Transport-Security:
  max-age=63072000; includeSubDomains; preload`, `Content-Security-Policy:
  frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Server-side masking** of private sellers' email and street address (F-1 is
  that phone is the exception).
- **Input validation** on the public API (F-2).
- Sensible CDN fronting (CloudFront) with cache TTLs.

---

## The crawler's own security posture

The tool in this repo is built to be a good citizen and to be safe to run.

- **No credential replay.** The example `fetch` snippets that seeded the project
  carried a full cookie jar — session hints plus Google Analytics (`_ga`),
  Facebook (`_fbp`), Criteo (`cto_bundle`) and consent IDs. **None of it is
  used.** Those cookies identify a *person's* browser; the crawler sends none,
  and verified that the public endpoints return full data without them.
- **PII minimisation** — the F-1 privacy rule, enforced in code.
- **Output-format injection defences.** CSV cells that begin `=`,`+`,`-`,`@`
  (or tab/CR) are apostrophe-prefixed against **formula injection (CWE-1236)**;
  the XLSX path writes user text as explicit `inlineStr` (never formulas),
  strips XML-illegal control chars and lone surrogates, escapes XML
  metacharacters, and enforces Excel's cell/row limits. Covered by the test
  suite.
- **No `eval`.** The RSC payload is parsed by bracket-matching + `JSON.parse` on
  extracted substrings, never executed.
- **Polite by default** — 2 workers, ≥1s spacing (~2 req/s), `Retry-After`
  honoured, 404/410 not retried. Touches none of `robots.txt`'s disallowed
  paths.
- **No secrets**; `data/`, `out/`, `node_modules/` are git-ignored so scraped
  PII is never committed.

## Known gaps / next steps

- `robots.txt` is reviewed by hand, not parsed at runtime — a production version
  should fetch and honour it per run.
- The findings above warrant an **authorised** assessment to confirm/quantify
  before any are treated as actionable, and coordinated disclosure to luxauto.
