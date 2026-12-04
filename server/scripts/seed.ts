/** Load the crawler's JSONL into Postgres.
 *
 * Reads every <SEED_DIR>/<type>/listings.jsonl, maps the crawler's camelCase
 * record to the table's columns, and bulk-inserts in batches inside one
 * transaction. Idempotent: ON CONFLICT (id) DO NOTHING, so re-running tops up
 * without duplicating.
 *
 * Privacy invariant (SECURITY.md F-1): private sellers' contact columns are
 * forced NULL here as well as being absent from the source, so a bad upstream
 * record can never smuggle a private number past the schema CHECK.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pool, closeDb } from '../src/db.ts';
import { config } from '../src/config.ts';

const COLUMNS = [
  'id', 'url', 'vehicle_type', 'transaction_type', 'category', 'make', 'model',
  'full_name', 'specification', 'manufacturing_year', 'manufacturing_date',
  'mileage_km', 'price_eur', 'strikethrough_price_eur', 'vat_recoverable',
  'fuel', 'gearbox', 'cubic_capacity', 'power_hp', 'external_color',
  'number_of_places', 'options', 'listing_format', 'status', 'published_at',
  'seller_type', 'seller_id', 'garage_name', 'garage_phone', 'garage_website',
  'city', 'zip_code', 'country', 'description', 'image_count', 'image_urls',
  'scraped_at',
] as const;

type Rec = Record<string, unknown>;
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const orNull = <T>(v: T | undefined): T | null => (v === undefined ? null : v);

// Defensive ingestion: real crawl data has occasional garbage (e.g. a mileage
// of 157,000,257,000 km). Rather than widen columns to fit nonsense, coerce any
// value outside the integer type's range to NULL. The count is reported at the
// end so data-quality issues are visible, not silently swallowed.
let sanitized = 0;
const bounded = (min: number, max: number) => (v: unknown): number | null => {
  if (v === undefined || v === null) return null;
  // The crawler emits some numeric fields (e.g. cubicCapacity) as strings;
  // accept a clean integer string, reject anything else.
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) n = Number(v);
  else { sanitized++; return null; }
  if (Number.isInteger(n) && n >= min && n <= max) return n;
  sanitized++;
  return null;
};
const i32 = bounded(-2_147_483_648, 2_147_483_647);
const i16 = bounded(-32_768, 32_767);

function rowValues(r: Rec): unknown[] {
  const isPrivate = r.sellerType === 'private';
  return [
    r.id, r.url, r.vehicleType, r.transactionType, orNull(r.category),
    orNull(r.make), orNull(r.model), orNull(r.fullName), orNull(r.specification),
    i16(r.manufacturingYear), orNull(r.manufacturingDate), i32(r.mileageKm),
    i32(r.priceEur), i32(r.strikethroughPriceEur), orNull(r.vatRecoverable),
    orNull(r.fuel), orNull(r.gearbox), i32(r.cubicCapacity), i32(r.power),
    orNull(r.externalColor), i16(r.numberOfPlaces), arr(r.options),
    orNull(r.listingFormat), orNull(r.status) ?? 'Active', orNull(r.publishedAt),
    r.sellerType, orNull(r.sellerId),
    isPrivate ? null : orNull(r.garageName),
    isPrivate ? null : orNull(r.garagePhone),
    isPrivate ? null : orNull(r.garageWebsite),
    orNull(r.city), orNull(r.zipCode), orNull(r.country), orNull(r.description),
    i32(r.imageCount) ?? 0, arr(r.imageUrls), orNull(r.scrapedAt),
  ];
}

function readAll(dir: string): Rec[] {
  const base = resolve(dir);
  if (!existsSync(base)) throw new Error(`SEED_DIR not found: ${base}`);
  const recs: Rec[] = [];
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(base, entry.name, 'listings.jsonl');
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (line.trim()) recs.push(JSON.parse(line));
    }
  }
  return recs;
}

async function insertBatch(client: import('pg').PoolClient, batch: Rec[]): Promise<void> {
  const cols = COLUMNS.join(', ');
  const params: unknown[] = [];
  const rowsSql = batch
    .map((r) => {
      const vals = rowValues(r);
      const start = params.length;
      params.push(...vals);
      return '(' + vals.map((_, i) => `$${start + i + 1}`).join(', ') + ')';
    })
    .join(', ');
  await client.query(
    `INSERT INTO listing (${cols}) VALUES ${rowsSql} ON CONFLICT (id) DO NOTHING`,
    params,
  );
}

async function main(): Promise<void> {
  const recs = readAll(config.seedDir);
  console.log(`Read ${recs.length} records from ${resolve(config.seedDir)}`);

  const BATCH = 1000; // 1000 x 37 cols = 37,000 params, under pg's 65,535 limit
  const client = await pool.connect();
  let inserted = 0;
  try {
    await client.query('BEGIN');
    await client.query('TRUNCATE listing');
    for (let i = 0; i < recs.length; i += BATCH) {
      const batch = recs.slice(i, i + BATCH);
      await insertBatch(client, batch);
      inserted += batch.length;
      process.stdout.write(`\r  inserted ${inserted}/${recs.length}`);
    }
    await client.query('COMMIT');
    await client.query('ANALYZE listing'); // refresh planner stats post-load
    process.stdout.write('\n');
    const { rows } = await client.query('SELECT count(*)::int AS n FROM listing');
    console.log(`Done. Table now holds ${rows[0].n} rows.`);
    if (sanitized) console.log(`Sanitized ${sanitized} out-of-range numeric value(s) to NULL.`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await closeDb();
  }
}

await main();
