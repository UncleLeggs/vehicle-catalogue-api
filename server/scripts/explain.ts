/** Runs EXPLAIN (ANALYZE, BUFFERS) on the queries the API relies on, so the
 *  "optimized" claim is verifiable, not asserted. Also contrasts keyset paging
 *  with the equivalent deep OFFSET to show why the hot path uses keyset.
 *
 *  Usage: npm run db:explain
 */

import { pool, closeDb } from '../src/db.ts';

interface Case { name: string; sql: string; params: unknown[]; }

const cases: Case[] = [
  {
    name: 'Recent feed, first page (keyset, no cursor)',
    sql: `SELECT id, published_at FROM listing
          WHERE status='Active' AND published_at IS NOT NULL
          ORDER BY published_at DESC, id DESC LIMIT 24`,
    params: [],
  },
  {
    name: 'Recent feed, deep page via KEYSET cursor (target: constant cost)',
    sql: `SELECT id, published_at FROM listing
          WHERE status='Active' AND published_at IS NOT NULL
            AND (published_at, id) < ($1, $2)
          ORDER BY published_at DESC, id DESC LIMIT 24`,
    params: ['2026-06-01 00:00:00', 2_000_000_000],
  },
  {
    name: 'Same depth via OFFSET 10000 (the anti-pattern keyset avoids)',
    sql: `SELECT id, published_at FROM listing
          WHERE status='Active' AND published_at IS NOT NULL
          ORDER BY published_at DESC, id DESC LIMIT 24 OFFSET 10000`,
    params: [],
  },
  {
    name: 'Filtered search: make + price range (composite / partial index)',
    sql: `SELECT id FROM listing
          WHERE status='Active' AND make=$1 AND price_eur BETWEEN $2 AND $3
          ORDER BY price_eur ASC, id ASC LIMIT 24`,
    params: ['BMW', 10000, 40000],
  },
  {
    name: 'Options containment: has ALL of these (GIN on options[])',
    sql: `SELECT id FROM listing
          WHERE status='Active' AND options @> $1::text[] LIMIT 24`,
    // Selective options: the planner picks the GIN index here. (For very common
    // options the planner correctly prefers a seq scan -- low selectivity makes
    // the index not worth it, which is the right call, not a missing index.)
    params: [['sieges_ventiles', 'affichage_tete_haute']],
  },
  {
    name: 'Free-text search (GIN on generated tsvector)',
    sql: `SELECT id FROM listing
          WHERE status='Active'
            AND search_vector @@ websearch_to_tsquery('simple', $1)
          LIMIT 24`,
    params: ['mercedes amg'],
  },
  {
    name: 'Facet counts: total + price-on-request in one pass',
    sql: `SELECT count(*), count(*) FILTER (WHERE price_eur IS NULL)
          FROM listing WHERE status='Active'`,
    params: [],
  },
];

async function main(): Promise<void> {
  for (const c of cases) {
    const { rows } = await pool.query(
      `EXPLAIN (ANALYZE, BUFFERS, SUMMARY FALSE) ${c.sql}`,
      c.params,
    );
    console.log(`\n### ${c.name}`);
    for (const r of rows) console.log('  ' + (r as Record<string, string>)['QUERY PLAN']);
  }
  await closeDb();
}

await main();
