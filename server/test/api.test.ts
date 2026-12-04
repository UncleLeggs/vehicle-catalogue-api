/** Integration tests. They run against the configured database via Fastify's
 *  in-process injection (no network port). If the DB is unreachable or empty
 *  the suite skips rather than failing, so `npm test` is safe before a seed.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { pool, closeDb } from '../src/db.ts';
import { config } from '../src/config.ts';

let app: FastifyInstance;
let ready = false;
let proId: number | null = null;
let privId: number | null = null;

before(async () => {
  try {
    const pro = await pool.query(
      `SELECT id FROM listing
       WHERE status='Active' AND seller_type='professional' AND garage_phone IS NOT NULL
       LIMIT 1`);
    const priv = await pool.query(
      `SELECT id FROM listing WHERE status='Active' AND seller_type='private' LIMIT 1`);
    proId = pro.rows[0]?.id ?? null;
    privId = priv.rows[0]?.id ?? null;
    ready = proId !== null;
  } catch {
    ready = false;
  }
  if (ready) app = await buildApp();
});

after(async () => {
  if (app) await app.close();
  await closeDb();
});

const guard = (t: { skip: (m: string) => void }) =>
  ready ? false : (t.skip('database not seeded; run db:schema + db:seed'), true);

// --- F-2: input validation ----------------------------------------------------
test('rejects an out-of-range param with a clean 400', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/v1/listings?priceMin=-5' });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { error: 'Invalid query parameters' });
});

test('rejects an unknown param (additionalProperties:false)', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/v1/listings?dropTable=1' });
  assert.equal(res.statusCode, 400);
});

test('a classic SQL payload is rejected at validation (layer 1)', async (t) => {
  if (guard(t)) return;
  // The `make` pattern does not permit quotes/semicolons, so the request never
  // even reaches a handler.
  const res = await app.inject({ url: `/v1/listings?make=${encodeURIComponent("x'; DROP TABLE listing;--")}` });
  assert.equal(res.statusCode, 400);
});

test('SQL metacharacters in free text are bound as a parameter (layer 2)', async (t) => {
  if (guard(t)) return;
  // `q` has no character pattern, so this reaches the DB -- where it is bound as
  // a parameter and handled as a literal search string, never as SQL.
  const res = await app.inject({ url: `/v1/listings?q=${encodeURIComponent("' OR '1'='1'; DROP TABLE listing;--")}` });
  assert.equal(res.statusCode, 200);
  assert.ok(Array.isArray(res.json().items));
  // The table is still there and populated: nothing was executed.
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM listing');
  assert.ok(rows[0].n > 0, 'listing table must be intact');
});

// --- F-1 / F-2: no PII in catalogue payloads -----------------------------------
const CONTACT_KEYS = ['phone', 'garagePhone', 'website', 'garageWebsite', 'email'];

test('search items carry no contact fields', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/v1/listings?limit=5' });
  assert.equal(res.statusCode, 200);
  for (const item of res.json().items) {
    for (const k of CONTACT_KEYS) assert.ok(!(k in item), `list item leaked ${k}`);
  }
});

test('detail carries no contact fields', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: `/v1/listings/${proId}` });
  assert.equal(res.statusCode, 200);
  for (const k of CONTACT_KEYS) assert.ok(!(k in res.json()), `detail leaked ${k}`);
});

test('a dealer reveal exposes a direct business number', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: `/v1/listings/${proId}/contact` });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().sellerType, 'professional');
  const direct = res.json().options.find((o: { channel: string }) => o.channel === 'direct');
  assert.ok(direct?.phone, 'dealer contact should expose a business phone');
});

test('a private reveal exposes a free relay + a modeled proxy, never a number', async (t) => {
  if (guard(t) || privId === null) { t.skip('no private listing seeded'); return; }
  const res = await app.inject({ url: `/v1/listings/${privId}/contact` });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.sellerType, 'private');
  const relay = body.options.find((o: { channel: string }) => o.channel === 'relay');
  const proxy = body.options.find((o: { channel: string }) => o.channel === 'phone_proxy');
  assert.ok(relay?.available && relay.endpoint.includes('/contact/message'), 'relay is available');
  assert.equal(proxy?.available, false, 'proxy is modeled, not provisioned');
  for (const o of body.options) assert.ok(!o.phone, 'no raw number for a private seller');
});

test('the relay accepts a buyer message and queues it', async (t) => {
  if (guard(t) || privId === null) { t.skip('no private listing seeded'); return; }
  const res = await app.inject({
    method: 'POST',
    url: `/v1/listings/${privId}/contact/message`,
    headers: { 'x-forwarded-for': '192.0.2.50' },
    payload: { message: 'Is this still available?', replyTo: 'buyer@example.test' },
  });
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().status, 'queued');
  assert.ok(Number.isInteger(res.json().reference), 'returns a message reference');
});

test('the relay rejects an empty message (400)', async (t) => {
  if (guard(t) || privId === null) { t.skip('no private listing seeded'); return; }
  const res = await app.inject({
    method: 'POST',
    url: `/v1/listings/${privId}/contact/message`,
    headers: { 'x-forwarded-for': '192.0.2.51' },
    payload: { message: '' },
  });
  assert.equal(res.statusCode, 400);
});

// --- F-3: rate limiting --------------------------------------------------------
test('the contact reveal endpoint rate-limits (429)', async (t) => {
  if (guard(t)) return;
  // Dedicated client IP so this test's burst does not consume the rate-limit
  // budget other tests rely on (the limiter keys off the proxied client IP).
  const headers = { 'x-forwarded-for': '198.51.100.7' };
  const n = config.rateLimit.contact + 3;
  let got429 = false;
  let first = 0;
  for (let i = 0; i < n; i++) {
    const res = await app.inject({ url: `/v1/listings/${proId}/contact`, headers });
    if (i === 0) first = res.statusCode;
    if (res.statusCode === 429) got429 = true;
  }
  assert.equal(first, 200, 'first reveal should succeed');
  assert.ok(got429, 'repeated reveals should eventually be throttled');
});

// --- F-4 / F-5 + positive controls: headers ------------------------------------
test('responses carry the hardened security headers', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/health' });
  const h = res.headers;
  assert.equal(h['x-powered-by'], undefined, 'X-Powered-By must be absent (F-4)');
  assert.match(String(h['content-security-policy']), /frame-ancestors 'none'/);
  assert.equal(h['x-frame-options'], 'DENY');
  assert.equal(h['x-content-type-options'], 'nosniff');
  assert.match(String(h['strict-transport-security']), /max-age=63072000/);
  assert.equal(h['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(String(h['permissions-policy']), /geolocation=\(\)/);
});

// --- optimization: keyset pagination is stable and advances --------------------
test('keyset pagination returns a cursor and a distinct next page', async (t) => {
  if (guard(t)) return;
  const p1 = await app.inject({ url: '/v1/listings?sort=recent&limit=5' });
  const body1 = p1.json();
  assert.equal(body1.paging.mode, 'keyset');
  assert.ok(body1.paging.nextCursor, 'first page should yield a cursor');
  const p2 = await app.inject({ url: `/v1/listings?sort=recent&limit=5&cursor=${encodeURIComponent(body1.paging.nextCursor)}` });
  const body2 = p2.json();
  const ids1 = new Set(body1.items.map((i: { id: number }) => i.id));
  for (const i of body2.items) assert.ok(!ids1.has(i.id), 'second page must not repeat first-page rows');
});

test('offset sort returns non-decreasing prices for price_asc', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/v1/listings?sort=price_asc&limit=20' });
  assert.equal(res.json().paging.mode, 'offset');
  const prices = res.json().items.map((i: { priceEur: number | null }) => i.priceEur).filter((p: number | null) => p !== null);
  for (let i = 1; i < prices.length; i++) assert.ok(prices[i] >= prices[i - 1], 'prices must be ascending');
});

test('facets return a total and grouped counts', async (t) => {
  if (guard(t)) return;
  const f = (await app.inject({ url: '/v1/listings/facets' })).json();
  assert.ok(typeof f.total === 'number' && f.total > 0);
  assert.ok(Array.isArray(f.byMake) && f.byMake.length > 0);
  assert.ok(typeof f.byMake[0].value === 'string' && f.byMake[0].count > 0);
});

test('count endpoint reflects a filter', async (t) => {
  if (guard(t)) return;
  const all = (await app.inject({ url: '/v1/listings/count' })).json().total;
  const diesel = (await app.inject({ url: '/v1/listings/count?fuel=diesel' })).json().total;
  assert.ok(diesel <= all, 'a filtered count cannot exceed the unfiltered total');
});

test('makes lists makes, and drills into models', async (t) => {
  if (guard(t)) return;
  const makes = (await app.inject({ url: '/v1/makes' })).json().makes;
  assert.ok(Array.isArray(makes) && makes.length > 0);
  const top = makes[0].value;
  const models = (await app.inject({ url: `/v1/makes?make=${encodeURIComponent(top)}` })).json();
  assert.equal(models.make, top);
  assert.ok(Array.isArray(models.models));
});

test('search is cacheable; contact reveal is not', async (t) => {
  if (guard(t)) return;
  const search = await app.inject({ url: '/v1/listings?limit=1' });
  assert.match(String(search.headers['cache-control']), /public/);
  const contact = await app.inject({ url: `/v1/listings/${proId}/contact`, headers: { 'x-forwarded-for': '203.0.113.9' } });
  assert.equal(contact.headers['cache-control'], 'no-store');
});

test('unknown listing id is a 404 with a clean body', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/v1/listings/999999999' });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { error: 'Listing not found' });
});

test('readiness reports the database is reachable', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/ready' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, 'ready');
});

test('the root path serves an HTML page (web client or hint)', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/' });
  assert.equal(res.statusCode, 200);
  assert.match(String(res.headers['content-type']), /text\/html/);
});

test('OpenAPI spec is served and documents the search route', async (t) => {
  if (guard(t)) return;
  const res = await app.inject({ url: '/openapi.json' });
  assert.equal(res.statusCode, 200);
  const spec = res.json();
  assert.ok(spec.openapi, 'has an openapi version');
  assert.ok(spec.paths['/v1/listings'], 'documents /v1/listings');
});
