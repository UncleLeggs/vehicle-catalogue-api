#!/usr/bin/env node
/**
 * luxauto <command> [options]
 *
 *   crawl      [--type t[,t]] [--max-pages N] [--limit N] [--no-details]
 *   discover   [--type t[,t]] [--max-pages N]
 *   types      probe which vehicle segments exist and how big they are
 *   export     rebuild listings.csv / .xlsx from the stored JSONL
 *   stats      what is on disk
 *
 * Shared: --out DIR --locale fr --concurrency N --delay MS
 */

import { join } from 'node:path';
import { config, type Locale, type Transaction } from './config.ts';
import { VEHICLE_TYPES, PART_TYPES, NOT_TYPES, probeAll } from './types.ts';
import { crawlType, crawlAll } from './crawl.ts';
import { Store } from './store.ts';
import { exportBoth } from './export/index.ts';
import { FIELDS } from './fields.ts';
import type { ListingRecord } from './fields.ts';

const USAGE = `luxauto <crawl|discover|types|export|stats> [options]

  --type t[,t]     vehicle types (default: all 7)
  --max-pages N    stop discovery after N search pages
  --limit N        stop after N new detail pages per type
  --no-details     discover listing URLs only
  --out DIR        output directory (default: ${config.outDir})
  --locale L       fr | en | de | pt (default: ${config.locale})
  --transaction T  sale | leasing | rent (default: ${config.transaction})
  --concurrency N  parallel detail requests (default: ${config.concurrency})
  --delay MS       minimum gap between requests (default: ${config.delayMs})
`;

export interface Args {
  command: string;
  types: string[];
  maxPages: number;
  limit: number;
  concurrency: number;
  delayMs: number;
  details: boolean;
  outDir: string;
  locale: Locale;
  transaction: Transaction;
}

/**
 * Parse argv, refusing anything that is not what it claims to be.
 *
 * The original took `Number(argv[i + 1])` and let NaN through, so
 * `--max-pages --limit 3` consumed the next flag as its value, became NaN, and
 * the crawl silently did nothing and exited 0. Under cron that is a green run
 * that collected no data, which is the worst kind of failure: indistinguishable
 * from success. Every numeric option is now validated and a bad one is fatal.
 */
export function parseArgs(argv: string[]): Args {
  const flags = new Set(['--no-details']);
  const opts: Record<string, string | true> = {};
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    if (flags.has(arg)) { opts[arg.slice(2)] = true; continue; }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${arg} needs a value`);
    }
    opts[arg.slice(2)] = value;
    i++;
  }

  const number = (name: string, fallback: number): number => {
    const raw = opts[name];
    if (raw === undefined || raw === true) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      throw new Error(`--${name} needs a positive number, got ${JSON.stringify(raw)}`);
    }
    return n;
  };

  const str = (name: string): string | undefined => {
    const raw = opts[name];
    return typeof raw === 'string' ? raw : undefined;
  };

  const types = str('type')
    ? str('type')!.split(',').map((t) => t.trim()).filter(Boolean)
    : [...VEHICLE_TYPES];

  return {
    command: positional[0] ?? 'help',
    types,
    maxPages: number('max-pages', Infinity),
    limit: number('limit', Infinity),
    concurrency: number('concurrency', config.concurrency),
    delayMs: number('delay', config.delayMs),
    details: opts['no-details'] !== true,
    outDir: str('out') ?? config.outDir,
    locale: (str('locale') as Locale) ?? config.locale,
    transaction: (str('transaction') as Transaction) ?? config.transaction,
  };
}

async function main(argv: string[]): Promise<void> {
  let a: Args;
  try {
    a = parseArgs(argv);
  } catch (error) {
    console.error(`luxauto: ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }

  const shared = {
    outDir: a.outDir, maxPages: a.maxPages, limit: a.limit,
    concurrency: a.concurrency, delayMs: a.delayMs,
    options: { locale: a.locale, transaction: a.transaction, baseUrl: config.baseUrl },
  };

  switch (a.command) {
    case 'types': {
      const probed = await probeAll([...VEHICLE_TYPES, ...PART_TYPES, ...NOT_TYPES], shared.options);
      for (const p of probed) {
        const label = p.exists ? `${p.total} listings, ${p.pages} pages` : `not a type (${p.reason})`;
        console.log(`  ${p.type.padEnd(12)} ${label}`);
      }
      return;
    }

    case 'discover':
    case 'crawl': {
      const details = a.command === 'crawl' && a.details;
      if (a.types.length === 1) {
        await crawlType(a.types[0]!, { ...shared, details });
      } else {
        await crawlAll(a.types, { ...shared, details });
      }
      return;
    }

    case 'export': {
      for (const type of a.types) {
        const store = new Store(join(a.outDir, type));
        const rows = await store.readAll();
        if (!rows.length) { console.log(`  ${type}: nothing stored`); continue; }
        const out = await exportBoth(rows, store.dir, 'listings', { sheetName: type });
        console.log(`  ${type}: ${out.rows} rows -> ${out.csv}, ${out.xlsx}`);
      }
      return;
    }

    case 'stats': {
      let total = 0;
      for (const type of a.types) {
        const rows = await new Store(join(a.outDir, type)).readAll();
        total += rows.length;
        const sources = rows.reduce<Record<string, number>>((acc, r: ListingRecord) => {
          const key = String(r.source);
          acc[key] = (acc[key] ?? 0) + 1;
          return acc;
        }, {});
        const detail = Object.entries(sources).map(([k, v]) => `${k} ${v}`).join(', ') || 'empty';
        console.log(`  ${type.padEnd(12)} ${String(rows.length).padStart(6)}  (${detail})`);
      }
      console.log(`  ${'total'.padEnd(12)} ${String(total).padStart(6)}  across ${FIELDS.length} columns`);
      return;
    }

    default:
      console.log(USAGE);
  }
}

const invokedDirectly = process.argv[1]?.endsWith('cli.ts') || process.argv[1]?.endsWith('cli.js');
if (invokedDirectly) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error('luxauto: fatal:', error);
    process.exit(1);
  });
}
