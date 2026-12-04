/** Runtime configuration, read once from the environment. */

function str(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required env var: ${name}`);
  }
  return v;
}

function int(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Env var ${name} must be a non-negative integer, got ${v}`);
  return n;
}

export const config = {
  databaseUrl: str('DATABASE_URL', 'postgres://localhost:5432/luxauto'),
  port: int('PORT', 8080),
  host: str('HOST', '127.0.0.1'),
  seedDir: str('SEED_DIR', './sample-data'),
  logLevel: str('LOG_LEVEL', 'info'),
  rateLimit: {
    global: int('RATE_LIMIT_GLOBAL', 120),
    contact: int('RATE_LIMIT_CONTACT', 10),
  },
  /** Public, cacheable reads: short TTL mirrors the CDN fronting in front of prod. */
  cacheControl: 'public, max-age=60, stale-while-revalidate=120',
} as const;

export type Config = typeof config;
