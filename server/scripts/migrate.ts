/** Minimal, dependency-free migration runner.
 *
 * Applies every migrations/*.sql not yet recorded in schema_migrations, in
 * filename order, each in its own transaction. Idempotent and forward-only:
 * re-running applies only what is new. Good enough to show reproducible schema
 * evolution without pulling in a migration framework; swap for node-pg-migrate
 * or similar once rollbacks and squashing matter.
 *
 * Usage: npm run db:migrate
 */

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool, closeDb } from '../src/db.ts';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

async function main(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

  const applied = new Set(
    (await pool.query<{ version: string }>('SELECT version FROM schema_migrations')).rows.map((r) => r.version),
  );

  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  let ran = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`applied ${file}`);
      ran++;
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`failed ${file}:`, (err as Error).message);
      throw err;
    } finally {
      client.release();
    }
  }
  console.log(ran === 0 ? 'up to date, nothing to apply' : `applied ${ran} migration(s)`);
  await closeDb();
}

await main();
