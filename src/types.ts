/**
 * Which vehicle types the site actually has, and how to reach them.
 *
 * There is no single API that lists the types, but the site's own sitemaps do:
 * sitemaps/sitemap-models-<locale>.xml enumerates every transaction/type pair
 * in that locale, which is where the localised vocabulary in config.ts comes
 * from. Live listing counts, though, change by the minute, so the numbers below
 * are a snapshot from the `types` probe, not a contract -- re-run `luxauto
 * types` to refresh them.
 *
 * Live counts, fr/vente, verified 2026-12-03:
 *
 *   voiture      17,350   868 pages
 *   moto          1,329    67
 *   pneu            815    41     (a part, not a vehicle -- see PART_TYPES)
 *   utilitaire      310    16
 *   quad            166     9
 *   velo             89     5
 *   remorque         46     3
 *   buggy            43     3
 *   camping_car      34     2
 *   accessoire_vo.   14     1     (part)
 *   tracteur         13     1
 *   caravane         10     1
 *   accessoire       10     1     (part)
 *   camion            1     1
 *   accessoire_moto   1     1     (part)
 *
 * Two traps worth keeping written down. The homepage once advertised a
 * `camping` segment that 404s; the real segment is `camping_car`, a live type
 * with its own listings (not a redirect to `caravane`, which is a separate
 * type). And `scooter` and `bateau` appear nowhere in the sitemap vocabulary
 * and 404, so "sounds like a vehicle" and "is a type" are different questions.
 */

import { config, typeSegment, transactionSegment, type Locale, type Transaction } from './config.ts';
import { getHtml, HttpError } from './http.ts';
import { parseSearchPage, pageCount } from './parse/search.ts';

/**
 * Real vehicles, largest first so a partial run still covers the most.
 *
 * Parts and accessories are deliberately excluded from the default crawl: a
 * tyre or a roof box has no mileage, fuel or gearbox, so forcing it through a
 * vehicle-shaped record yields a row that is mostly null and misleading. They
 * remain reachable with `--type pneu` for anyone who wants them, and their
 * segments are in config.ts so the URL still localises correctly.
 */
export const VEHICLE_TYPES: readonly string[] = [
  'voiture', 'moto', 'utilitaire', 'quad', 'velo',
  'remorque', 'buggy', 'camping_car', 'tracteur', 'caravane', 'camion',
];

/** Listings that are not vehicles: crawlable on request, excluded by default. */
export const PART_TYPES: readonly string[] = ['pneu', 'accessoire', 'accessoire_voiture', 'accessoire_moto'];

/** Probed and found not to be types, kept so they are not re-probed blindly. */
export const NOT_TYPES: readonly string[] = ['camping', 'scooter', 'bateau'];

export interface UrlOptions {
  baseUrl?: string;
  locale?: Locale;
  transaction?: Transaction;
}

export const searchUrl = (type: string, page = 1, {
  baseUrl = config.baseUrl, locale = config.locale, transaction = config.transaction,
}: UrlOptions = {}): string => {
  // Page 1 is canonical without the parameter: `?page=1` 301-redirects to the
  // bare path, so omitting it saves a redirect on the most common request.
  const path = `${baseUrl}/${locale}/${transactionSegment(transaction, locale)}/${typeSegment(type, locale)}`;
  return page > 1 ? `${path}?page=${page}` : path;
};

export interface ProbeResult {
  type: string;
  exists: boolean;
  total: number | null;
  pages: number;
  reason?: string;
  errored?: boolean;
}

/**
 * Ask the site about one segment: does it exist, and how big is it?
 *
 * A 404 is an answer ("not a type"), not a failure, and is reported as such so
 * a probe sweep does not look like a broken network.
 */
export async function probeType(type: string, options: UrlOptions = {}): Promise<ProbeResult> {
  const url = searchUrl(type, 1, options);
  try {
    const { total, urls } = parseSearchPage(await getHtml(url));
    if (!urls.length) return { type, exists: false, reason: 'page served, no listings', total: 0, pages: 0 };
    return { type, exists: true, total: total ?? urls.length, pages: pageCount(total ?? urls.length) };
  } catch (error) {
    if (error instanceof HttpError && (error.status === 404 || error.status === 410)) {
      return { type, exists: false, reason: `HTTP ${error.status}`, total: 0, pages: 0 };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { type, exists: false, reason: message, total: null, pages: 0, errored: true };
  }
}

export async function probeAll(
  types: readonly string[] = [...VEHICLE_TYPES, ...PART_TYPES, ...NOT_TYPES],
  options: UrlOptions = {},
): Promise<ProbeResult[]> {
  const out: ProbeResult[] = [];
  for (const type of types) out.push(await probeType(type, options));
  return out;
}
