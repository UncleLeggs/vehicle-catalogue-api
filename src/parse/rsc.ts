/**
 * Reading the Next.js RSC flight payload.
 *
 * The detail page is a React Server Components render. The data is not in the
 * markup -- it is in a sequence of `self.__next_f.push([1,"..."])` calls whose
 * concatenated, JSON-unescaped contents form one long "flight" stream. Inside
 * it sits a complete `listing` object: vehicle, price, seller, images,
 * description. That is why one request per listing yields both the summary and
 * the full detail, which is what makes this site an order of magnitude cheaper
 * to crawl than one that needs a second request per item.
 *
 * The stream is not JSON, so it cannot simply be parsed. The three functions
 * below are each here for a specific way that bites.
 */

/** Concatenate and unescape every flight chunk on the page. */
export function extractFlight(html: string | null | undefined): string {
  let flight = '';
  for (const m of String(html ?? '').matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      // Each chunk is a JSON string literal; parsing it applies the escaping.
      flight += JSON.parse(`"${m[1]}"`) as string;
    } catch {
      /* a chunk that will not parse is skipped rather than failing the page */
    }
  }
  return flight;
}

/**
 * The balanced `{...}` text starting at `start`.
 *
 * Needed because the listing object is embedded in a larger stream with no
 * terminator: a regex cannot find its end, and counting braces naively breaks
 * on the first `}` inside a string. Descriptions are full of braces and
 * quotes, so string state and escapes are both tracked.
 */
export function balancedObject(s: string, start: number): string | null {
  if (s[start] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

/**
 * Resolve an RSC text-row reference like "$9e" to the text it points at.
 *
 * Long strings are not inlined; they are hoisted into rows of the form
 * `\n9e:T<hexByteLength>,<text>` and referenced by id. The description is
 * always one of these, so without this the longest field on every listing
 * would be the literal string "$9e".
 *
 * The length is in UTF-8 *bytes* while JavaScript slices by UTF-16 code unit.
 * Every character is at least one byte, so taking `byteLen` characters is
 * always enough text; re-encoding and cutting at `byteLen` bytes then lands on
 * the true end. Cutting by characters alone would truncate any description
 * containing an accent -- which, on a French-language site, is all of them.
 */
export function resolveTextRow(flight: string, ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  if (!/^\$[0-9a-f]+$/.test(ref)) return ref.startsWith('$') ? null : ref;

  const marker = `\n${ref.slice(1)}:T`;
  let i = flight.indexOf(marker);
  if (i < 0) return null;
  i += marker.length;

  const comma = flight.indexOf(',', i);
  if (comma < 0) return null;
  const byteLen = parseInt(flight.slice(i, comma), 16);
  if (!Number.isFinite(byteLen)) return null;

  const enough = flight.slice(comma + 1, comma + 1 + byteLen);
  return Buffer.from(enough, 'utf8').subarray(0, byteLen).toString('utf8');
}

export interface RscListing {
  id?: number;
  seller?: unknown;
  vehicle?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * The fully materialised `listing` object for `id`.
 *
 * The stream holds the listing more than once: later copies replace whole
 * sub-objects with back-references like "$9b", so picking the first match can
 * yield a record whose seller is the string "$9b". Every copy is examined and
 * the one with a real `seller` object wins; a partial copy is kept only as a
 * fallback so a page with no complete copy still produces something.
 */
export function extractListing(flight: string, id: number): RscListing | null {
  let fallback: RscListing | null = null;
  let pos = -1;
  const needle = '"listing":{';

  while ((pos = flight.indexOf(needle, pos + 1)) >= 0) {
    const text = balancedObject(flight, pos + '"listing":'.length);
    if (!text) continue;
    let obj: RscListing;
    try {
      obj = JSON.parse(text) as RscListing;
    } catch {
      continue;
    }
    if (obj?.id !== id) continue;
    if (obj.seller && typeof obj.seller === 'object') return obj;
    fallback ??= obj;
  }
  return fallback;
}

/** Every `<script type="application/ld+json">` block on the page, parsed. */
export function extractLdJson(html: string | null | undefined): unknown[] {
  const out: unknown[] = [];
  const re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g;
  for (const m of String(html ?? '').matchAll(re)) {
    try {
      out.push(JSON.parse(m[1] as string));
    } catch {
      /* a malformed block is ignored, not fatal */
    }
  }
  return out;
}
