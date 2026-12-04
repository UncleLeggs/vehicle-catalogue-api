/**
 * A search results page -> listing URLs and the total count.
 *
 * The page's `ItemList` ld+json block carries `numberOfItems` for the whole
 * result set plus the 20 URLs on this page, so page one tells you how many
 * pages there are without fetching any of them.
 */

import { extractLdJson } from './rsc.ts';
import { num } from '../normalize.ts';
import { typeSegment, type Locale } from '../config.ts';

export const PER_PAGE = 20;

export interface SearchPage {
  total: number | null;
  urls: string[];
}

interface ItemList {
  '@type'?: string;
  numberOfItems?: unknown;
  itemListElement?: Array<string | { url?: string }>;
}

export function parseSearchPage(html: string): SearchPage {
  const list = extractLdJson(html).find(
    (x): x is ItemList => (x as ItemList)?.['@type'] === 'ItemList',
  );
  const urls = (list?.itemListElement ?? [])
    .map((e) => (typeof e === 'string' ? e : e?.url))
    .filter((u): u is string => typeof u === 'string' && u !== '');
  return { total: num(list?.numberOfItems), urls };
}

/**
 * How many pages the result set spans.
 *
 * Derived from the declared total rather than from how many URLs page one
 * happened to return: a short first page -- a type with only ten listings --
 * would otherwise make every result set look like a single page.
 */
export function pageCount(total: number | null | undefined, perPage = PER_PAGE): number {
  if (total === null || total === undefined || !Number.isFinite(total) || total <= 0) return 0;
  return Math.ceil(total / perPage);
}

export interface DetailRef {
  id: number;
  slug: string;
  url: string;
}

/**
 * The canonical detail URL for a listing URL found in the search results.
 *
 * The ld+json `ItemList` emits a mixed, non-canonical form -- e.g.
 * /fr/sale/voiture/<slug>: the `fr` locale with the English `sale` and the
 * French `voiture`. Left as-is it 301-redirects, which works but stores a URL
 * the site does not consider canonical and costs a redirect per page. The page
 * that actually serves the listing is /<locale>/<localised-type>/<slug> (no
 * transaction segment), so the URL is rebuilt from the slug rather than reused.
 *
 * The numeric id is the slug's trailing digits and is what the RSC payload is
 * keyed by, so a slug without one cannot be matched to its listing object and
 * is dropped.
 */
export function toDetail(
  url: string,
  { baseUrl, locale, type }: { baseUrl: string; locale: Locale; type: string },
): DetailRef | null {
  const slug = String(url ?? '').split('?')[0]?.split('#')[0]?.split('/').filter(Boolean).pop() ?? '';
  const m = slug.match(/-(\d+)$/);
  if (!m) return null;
  return {
    id: Number(m[1]),
    slug,
    url: `${baseUrl}/${locale}/${typeSegment(type, locale)}/${slug}`,
  };
}
