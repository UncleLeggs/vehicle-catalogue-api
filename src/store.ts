/**
 * The on-disk record of a crawl, and what makes it resumable.
 *
 * JSONL is the working store: one record per line, appended as it is scraped,
 * so a run killed at hour three keeps everything up to that point. CSV and
 * XLSX are rebuilt from it at the end, which is why they are derived artefacts
 * rather than things written incrementally.
 */

import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ListingRecord } from './fields.ts';
import type { DetailRef } from './parse/search.ts';

export class Store {
  readonly dir: string;
  readonly jsonl: string;
  readonly urls: string;

  constructor(dir: string) {
    this.dir = dir;
    this.jsonl = join(dir, 'listings.jsonl');
    this.urls = join(dir, 'urls.json');
  }

  async open(): Promise<this> {
    await mkdir(this.dir, { recursive: true });
    return this;
  }

  /**
   * The ids already on disk.
   *
   * A truncated final line -- the shape a killed process leaves -- is skipped
   * rather than throwing, because refusing to start is a worse answer than
   * re-scraping one listing.
   */
  async doneIds(): Promise<Set<number>> {
    const ids = new Set<number>();
    if (!existsSync(this.jsonl)) return ids;
    const text = await readFile(this.jsonl, 'utf8');
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      try {
        const id = (JSON.parse(line) as ListingRecord)?.id;
        if (typeof id === 'number') ids.add(id);
      } catch {
        /* partial trailing line from an interrupted run */
      }
    }
    return ids;
  }

  async append(record: ListingRecord): Promise<void> {
    await appendFile(this.jsonl, `${JSON.stringify(record)}\n`, 'utf8');
  }

  async readAll(): Promise<ListingRecord[]> {
    if (!existsSync(this.jsonl)) return [];
    const text = await readFile(this.jsonl, 'utf8');
    const rows: ListingRecord[] = [];
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      try {
        rows.push(JSON.parse(line) as ListingRecord);
      } catch {
        /* as above */
      }
    }
    return rows;
  }

  /**
   * Save the discovered URL list.
   *
   * Written incrementally, after every search page rather than once at the
   * end. The original wrote it only after the whole discovery phase, so a run
   * interrupted on page 49 of 67 lost all 49 pages and restarted discovery
   * from scratch -- resumable for the slow half of the job and not for the
   * other.
   */
  async saveUrls(list: DetailRef[]): Promise<void> {
    await writeFile(this.urls, JSON.stringify(list, null, 2), 'utf8');
  }

  async loadUrls(): Promise<DetailRef[]> {
    if (!existsSync(this.urls)) return [];
    try {
      const parsed = JSON.parse(await readFile(this.urls, 'utf8')) as unknown;
      return Array.isArray(parsed) ? (parsed as DetailRef[]) : [];
    } catch {
      return [];
    }
  }
}
