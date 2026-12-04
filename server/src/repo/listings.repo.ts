/** All SQL for listings. Every value is bound as a parameter ($1, $2, ...);
 *  nothing from the request is ever concatenated into SQL. */

import { query } from '../db.ts';
import type { DbListing } from '../mappers.ts';
import type { SearchQuery } from '../schemas.ts';

// Lean column list for search results: the heavy `description` and the full
// image array are NOT fetched, and contact columns are nulled at the source --
// a list view has no business reading PII (defence in depth for F-1).
const LIST_COLS = `
  id, url, vehicle_type, transaction_type, category, make, model, full_name,
  specification, manufacturing_year, manufacturing_date, mileage_km, price_eur,
  strikethrough_price_eur, vat_recoverable, fuel, gearbox, cubic_capacity,
  power_hp, external_color, number_of_places, options, listing_format, status,
  published_at, seller_type, seller_id, garage_name,
  NULL::text AS garage_phone, NULL::text AS garage_website,
  city, zip_code, country, NULL::text AS description,
  image_count, (image_urls)[1:1] AS image_urls, scraped_at`;

const FULL_COLS = '*';

/** Accumulates WHERE fragments and their bound parameters together, so they can
 *  never drift out of sync. */
class Filter {
  readonly clauses: string[] = ["status = 'Active'"];
  readonly params: unknown[] = [];
  private add(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }
  eq(col: string, value: unknown): void { if (value !== undefined) this.clauses.push(`${col} = ${this.add(value)}`); }
  gte(col: string, value: unknown): void { if (value !== undefined) this.clauses.push(`${col} >= ${this.add(value)}`); }
  lte(col: string, value: unknown): void { if (value !== undefined) this.clauses.push(`${col} <= ${this.add(value)}`); }
  raw(fragment: string, value: unknown): void { this.params.push(value); this.clauses.push(fragment.replace('?', `$${this.params.length}`)); }
  get where(): string { return this.clauses.join(' AND '); }
}

function filtersFor(q: SearchQuery): Filter {
  const f = new Filter();
  f.eq('make', q.make);
  f.eq('model', q.model);
  f.eq('fuel', q.fuel);
  f.eq('gearbox', q.gearbox);
  f.eq('vehicle_type', q.vehicleType);
  f.eq('transaction_type', q.transaction);
  f.gte('price_eur', q.priceMin);
  f.lte('price_eur', q.priceMax);
  f.gte('manufacturing_year', q.yearMin);
  f.lte('manufacturing_year', q.yearMax);
  f.lte('mileage_km', q.mileageMax);
  f.gte('power_hp', q.powerMin);
  if (q.q) f.raw("search_vector @@ websearch_to_tsquery('simple', ?)", q.q);
  if (q.options) f.raw('options @> ?::text[]', q.options.split(','));
  return f;
}

// --- Keyset cursor (sort=recent) ----------------------------------------------
// Opaque base64url of {t, id}. Keyset paging compares (published_at, id) against
// the last row of the previous page, so page N costs the same as page 1 -- no
// OFFSET scan that grows with depth.
interface Cursor { t: string; id: number; }
export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}
export function decodeCursor(s: string): Cursor | null {
  try {
    const c = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    if (typeof c?.t === 'string' && typeof c?.id === 'number') return c;
  } catch { /* fall through */ }
  return null;
}

const OFFSET_SORTS: Record<string, string> = {
  price_asc:  'price_eur ASC NULLS LAST, id ASC',
  price_desc: 'price_eur DESC NULLS LAST, id DESC',
  mileage_asc:'mileage_km ASC NULLS LAST, id ASC',
  year_desc:  'manufacturing_year DESC NULLS LAST, id DESC',
};

export interface SearchPage {
  items: DbListing[];
  nextCursor: string | null; // keyset mode
  page: number | null;       // offset mode
  sort: string;
}

export async function search(q: SearchQuery): Promise<SearchPage> {
  const f = filtersFor(q);

  if (q.sort === 'recent') {
    // Keyset: newest first, stable tiebreak on id. published_at IS NOT NULL so
    // the (published_at,id) comparison is total and the partial index applies.
    f.clauses.push('published_at IS NOT NULL');
    if (q.cursor) {
      const c = decodeCursor(q.cursor);
      if (c) {
        f.params.push(c.t, c.id);
        f.clauses.push(`(published_at, id) < ($${f.params.length - 1}, $${f.params.length})`);
      }
    }
    f.params.push(q.limit);
    const rows = await query<DbListing>(
      `SELECT ${LIST_COLS} FROM listing WHERE ${f.where}
       ORDER BY published_at DESC, id DESC LIMIT $${f.params.length}`,
      f.params,
    );
    const last = rows.at(-1);
    const nextCursor = rows.length === q.limit && last?.published_at
      ? encodeCursor({ t: last.published_at.toISOString(), id: last.id })
      : null;
    return { items: rows, nextCursor, page: null, sort: q.sort };
  }

  // Secondary sorts: offset paging, bounded by the schema (page<=500) so the
  // worst-case OFFSET stays sane. Keyset generalises to these too; offset is
  // kept here to show the trade-off is a deliberate, bounded choice.
  const order = OFFSET_SORTS[q.sort] ?? OFFSET_SORTS.price_asc!;
  const offset = (q.page - 1) * q.limit;
  f.params.push(q.limit, offset);
  const rows = await query<DbListing>(
    `SELECT ${LIST_COLS} FROM listing WHERE ${f.where}
     ORDER BY ${order} LIMIT $${f.params.length - 1} OFFSET $${f.params.length}`,
    f.params,
  );
  return { items: rows, nextCursor: null, page: q.page, sort: q.sort };
}

export async function count(q: SearchQuery): Promise<number> {
  const f = filtersFor(q);
  const [row] = await query<{ n: number }>(
    `SELECT count(*)::bigint AS n FROM listing WHERE ${f.where}`,
    f.params,
  );
  return row?.n ?? 0;
}

export interface Facets {
  total: number;
  priceOnRequest: number;
  byMake: { value: string; count: number }[];
  byFuel: { value: string; count: number }[];
  byTransaction: { value: string; count: number }[];
}

export async function facets(q: SearchQuery): Promise<Facets> {
  const f = filtersFor(q);
  const where = f.where;
  const p = f.params;
  // Totals + price-on-request in one pass with FILTER aggregates.
  const [totals] = await query<{ total: number; por: number }>(
    `SELECT count(*)::bigint AS total,
            count(*) FILTER (WHERE price_eur IS NULL)::bigint AS por
       FROM listing WHERE ${where}`, p);
  const grp = (col: string, limit: number) =>
    query<{ value: string; count: number }>(
      `SELECT ${col} AS value, count(*)::bigint AS count FROM listing
       WHERE ${where} AND ${col} IS NOT NULL
       GROUP BY ${col} ORDER BY count DESC, value ASC LIMIT ${limit}`, p);
  const [byMake, byFuel, byTransaction] = await Promise.all([
    grp('make', 20), grp('fuel', 10), grp('transaction_type', 5),
  ]);
  return {
    total: totals?.total ?? 0,
    priceOnRequest: totals?.por ?? 0,
    byMake, byFuel, byTransaction,
  };
}

export async function byId(id: number): Promise<DbListing | null> {
  const [row] = await query<DbListing>(
    `SELECT ${FULL_COLS} FROM listing WHERE id = $1`, [id]);
  return row ?? null;
}

/** Store a buyer's message to a seller via the free in-app relay. Returns the
 *  new message id (the buyer's reference). The seller's contact is never read
 *  or returned here. */
export async function saveRelayMessage(
  listingId: number,
  sellerId: number | null,
  body: string,
  replyTo: string | null,
): Promise<number> {
  const [row] = await query<{ id: number }>(
    `INSERT INTO relay_message (listing_id, seller_id, body, reply_to)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [listingId, sellerId, body, replyTo],
  );
  return row!.id;
}

export async function makes(): Promise<{ value: string; count: number }[]> {
  return query(`SELECT make AS value, count(*)::bigint AS count FROM listing
                WHERE status='Active' AND make IS NOT NULL
                GROUP BY make ORDER BY count DESC, value ASC`);
}

export async function modelsOf(make: string): Promise<{ value: string; count: number }[]> {
  return query(`SELECT model AS value, count(*)::bigint AS count FROM listing
                WHERE status='Active' AND make = $1 AND model IS NOT NULL
                GROUP BY model ORDER BY count DESC, value ASC`, [make]);
}
