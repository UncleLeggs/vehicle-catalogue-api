/** Small, pure coercion helpers. Kept separate from the seeder so they can be
 *  unit-tested without a database. */

export const INT32 = { min: -2_147_483_648, max: 2_147_483_647 } as const;
export const INT16 = { min: -32_768, max: 32_767 } as const;

/**
 * Coerce a possibly-dirty value to an integer within [min, max], else null.
 *
 * Accepts numbers and clean integer strings (the crawler emits some numeric
 * fields as strings). Rejects floats, non-numeric strings, and out-of-range
 * values -- real crawl data contains e.g. a mileage of 157,000,257,000, which
 * must not be silently truncated into an int column.
 */
export function coerceInt(v: unknown, min: number, max: number): number | null {
  if (v === undefined || v === null) return null;
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) n = Number(v);
  else return null;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** True when a value was present but could not be coerced -- i.e. it was
 *  sanitized away, as opposed to simply absent. Used to report data quality. */
export function wasSanitized(v: unknown, coerced: number | null): boolean {
  return v !== undefined && v !== null && coerced === null;
}
