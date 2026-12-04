/**
 * Turning what the page says into what a column should hold.
 *
 * The rule throughout: an absent value is `null`, never `''`, `0` or the string
 * `"null"`. An empty string renders in a spreadsheet as a filled-in blank and
 * counts as "has a value" in every downstream filter; zero is a real price.
 */

/** RSC marks an unresolved reference as "$9e" and an absent one as "$undefined". */
export const isRef = (v: unknown): v is string => typeof v === 'string' && v.startsWith('$');

/** `''`, `undefined` and unresolved RSC references all mean "not present". */
export const clean = (v: unknown): string | null =>
  v === undefined || v === null || v === '' || isRef(v) ? null : (v as string);

export const nullIfBlank = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v);
  return s.trim() === '' ? null : s;
};

/**
 * A number, or null -- but 0 is a number.
 *
 * Strips the currency symbols and thin spaces the site formats prices with
 * ("19 890 €"), which `Number()` alone rejects.
 */
export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '' || isRef(v)) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

/**
 * An ISO timestamp from either epoch milliseconds or a date string.
 *
 * `createdAt` arrives as 1792603674741. Passing that to `new Date()` as seconds
 * would land in 1970, so the units are not guessed: a bare number is treated as
 * milliseconds, which is what the site sends.
 */
export const toIso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '' || isRef(v)) return null;
  const d = typeof v === 'number' ? new Date(v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
  '&apos;': "'", '&nbsp;': ' ', '&euro;': '€',
};

/**
 * Readable plain text from the description HTML.
 *
 * Block boundaries become newlines before tags are stripped, or every paragraph
 * and list item would run into the next word with no separator.
 */
export function htmlToText(html: unknown): string | null {
  if (html === null || html === undefined) return null;
  const text = String(html)
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;|&#39;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text === '' ? null : text;
}

/** Two-letter uppercase country, or null. */
export const country = (v: unknown): string | null => {
  const s = nullIfBlank(clean(v));
  return s === null ? null : s.trim().toUpperCase().slice(0, 2);
};
