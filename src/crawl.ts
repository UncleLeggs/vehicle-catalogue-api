/**
 * The crawl itself: discover, then fetch details, then export.
 *
 * Phases are separate and each is resumable, because the two have very
 * different costs. Discovery is ~965 requests for the whole site; details are
 * ~19,000. Losing the second to a crash you could have resumed is the
 * expensive mistake, so every record is appended the moment it is parsed.
 */

import { join } from 'node:path';
import { config, type Locale, type Transaction } from './config.ts';
import { getHtml, HttpError, Limiter } from './http.ts';
import { parseSearchPage, pageCount, toDetail, type DetailRef } from './parse/search.ts';
import { parseDetail } from './parse/detail.ts';
import { searchUrl } from './types.ts';
import { Store } from './store.ts';
import { exportBoth } from './export/index.ts';

const log = (...args: unknown[]): void => console.log(...args);

export interface CrawlOptions {
  outDir?: string;
  maxPages?: number;
  limit?: number;
  details?: boolean;
  concurrency?: number;
  delayMs?: number;
  options?: { locale?: Locale; transaction?: Transaction; baseUrl?: string };
}

interface DiscoverOptions {
  store: Store;
  maxPages?: number;
  options?: { locale?: Locale; transaction?: Transaction; baseUrl?: string };
  onPage?: (info: { page: number; totalPages: number; found: number }) => void;
}

/**
 * Every listing URL for one vehicle type.
 *
 * The URL list is saved after each page, so an interrupted discovery resumes
 * from what it already found instead of starting over.
 */
export async function discover(type: string, { store, maxPages = Infinity, options = {}, onPage }: DiscoverOptions): Promise<DetailRef[]> {
  const found = new Map<number, DetailRef>();
  for (const entry of await store.loadUrls()) {
    if (entry?.id !== undefined) found.set(entry.id, entry);
  }

  let totalPages = Infinity;
  const base = {
    baseUrl: options.baseUrl ?? config.baseUrl,
    locale: options.locale ?? config.locale,
    type,
  };

  for (let page = 1; page <= Math.min(totalPages, maxPages); page++) {
    const { total, urls } = parseSearchPage(await getHtml(searchUrl(type, page, options)));

    if (page === 1) {
      const pages = pageCount(total ?? urls.length);
      if (pages > 0) totalPages = pages;
    }
    if (!urls.length) break;

    for (const url of urls) {
      const detail = toDetail(url, base);
      if (detail) found.set(detail.id, detail);
    }
    await store.saveUrls([...found.values()]);
    onPage?.({ page, totalPages, found: found.size });
  }

  return [...found.values()];
}

export interface FetchStats {
  ok: number;
  gone: number;
  unparsed: number;
  failed: number;
  bySource: Record<string, number>;
  left?: number;
}

interface FetchOptions {
  store: Store;
  type?: string | null;
  concurrency?: number;
  delayMs?: number;
  onProgress?: (stats: FetchStats) => void;
}

/**
 * Fetch and store the detail page for each queued listing.
 *
 * A 404 is counted separately from an error: a listing sold and withdrawn mid
 * crawl is normal and says nothing about the crawler's health, while a run
 * full of timeouts does.
 */
export async function fetchDetails(queue: DetailRef[], { store, type, concurrency, delayMs, onProgress }: FetchOptions): Promise<FetchStats> {
  const gate = new Limiter(concurrency ?? config.concurrency, delayMs ?? config.delayMs);
  const pending = [...queue];
  const stats: FetchStats = { ok: 0, gone: 0, unparsed: 0, failed: 0, bySource: { rsc: 0, 'ld+json': 0 } };

  const worker = async (): Promise<void> => {
    for (let item = pending.shift(); item; item = pending.shift()) {
      try {
        const html = await getHtml(item.url, { gate });
        const record = parseDetail(html, { url: item.url, id: item.id, typeSegment: type ?? null });
        if (record) {
          await store.append(record);
          stats.ok++;
          const source = String(record.source);
          stats.bySource[source] = (stats.bySource[source] ?? 0) + 1;
        } else {
          stats.unparsed++;
          log(`  could not parse ${item.url}`);
        }
      } catch (error) {
        if (error instanceof HttpError && (error.status === 404 || error.status === 410)) {
          stats.gone++;
        } else {
          stats.failed++;
          log(`  ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const done = stats.ok + stats.gone + stats.unparsed + stats.failed;
      if (done % 50 === 0) onProgress?.({ ...stats, left: pending.length });
    }
  };

  await Promise.all(Array.from({ length: gate.concurrency }, worker));
  return stats;
}

export interface CrawlResult {
  type: string;
  urls: number;
  records: number;
  stats?: FetchStats;
}

/** One vehicle type, end to end. */
export async function crawlType(type: string, {
  outDir = config.outDir, maxPages = Infinity, limit = Infinity,
  details = true, concurrency, delayMs, options = {},
}: CrawlOptions = {}): Promise<CrawlResult> {
  const store = await new Store(join(outDir, type)).open();

  log(`[${type}] discovering`);
  const urls = await discover(type, {
    store, maxPages, options,
    onPage: ({ page, totalPages, found }) =>
      log(`[${type}] search page ${page}/${totalPages === Infinity ? '?' : totalPages} - ${found} listings`),
  });
  log(`[${type}] ${urls.length} listing URLs`);
  if (!details) return { type, urls: urls.length, records: 0 };

  const done = await store.doneIds();
  const queue = urls.filter((u) => !done.has(u.id)).slice(0, limit);
  log(`[${type}] ${done.size} already stored, ${queue.length} to fetch`);

  const stats = await fetchDetails(queue, {
    store, type, concurrency, delayMs,
    onProgress: (s) => log(`[${type}] ${s.ok} ok, ${s.gone} gone, ${s.failed} failed, ${s.left} left`),
  });

  const rows = await store.readAll();
  const written = await exportBoth(rows, store.dir, 'listings', { sheetName: type });
  log(`[${type}] ${stats.ok} new, ${stats.gone} gone, ${stats.unparsed} unparsed, ${stats.failed} failed`);
  log(`[${type}] ${written.rows} rows -> ${written.csv} and ${written.xlsx}`);

  return { type, urls: urls.length, records: rows.length, stats };
}

/**
 * The whole platform, smallest type first.
 *
 * Deliberate ordering: the small types prove the pipeline in under a minute,
 * so a problem surfaces before the two and a half hours that `voiture` takes
 * rather than after it.
 */
export async function crawlAll(types: readonly string[], opts: CrawlOptions = {}): Promise<{ results: CrawlResult[]; combined: { csv: string; xlsx: string; rows: number } }> {
  const results: CrawlResult[] = [];
  for (const type of [...types].reverse()) {
    results.push(await crawlType(type, opts));
  }

  const all: Awaited<ReturnType<Store['readAll']>> = [];
  for (const r of results) {
    const store = new Store(join(opts.outDir ?? config.outDir, r.type));
    for (const row of await store.readAll()) all.push(row);
  }
  const combined = await exportBoth(all, opts.outDir ?? config.outDir, 'all-listings', { sheetName: 'All listings' });
  log(`[all] ${combined.rows} rows -> ${combined.csv} and ${combined.xlsx}`);

  return { results, combined };
}
