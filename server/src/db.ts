/** A single shared pg Pool plus a tiny typed query helper. */

import pg from 'pg';
import { config } from './config.ts';

// node-postgres returns bigint (int8) as a string to avoid precision loss.
// Our ids and counts fit safely in a JS number, so parse them back for clean
// JSON. (Do NOT do this blindly for columns that can exceed 2^53.)
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  // Statement timeout is a cheap safety net against a pathological query
  // pinning a connection; tune per endpoint if needed.
  statement_timeout: 5_000,
});

export type Row = Record<string, unknown>;

/** Parameterised query. Every call site passes values as params -- never string
 *  interpolation -- so user input cannot reach the SQL grammar (no injection). */
export async function query<T = Row>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const res = await pool.query(text, params as unknown[]);
  return res.rows as T[];
}

export async function closeDb(): Promise<void> {
  await pool.end();
}
