/** Derived export: one XLSX workbook written from a set of rows. */

import { basename, join } from 'node:path';
import { exportXlsx } from './xlsx.ts';
import type { ListingRecord } from '../fields.ts';

// The CSV builder stays available as a library utility (it carries the
// formula-injection defence), but the crawl's derived output is XLSX only:
// the raw JSONL is the machine-readable source, XLSX the one to open and read.
export { exportCsv, buildCsv, csvCell } from './csv.ts';
export { exportXlsx, buildXlsx, sheetXml, cell, columnName, xmlText, safeSheetName } from './xlsx.ts';

export interface ExportResult {
  xlsx: string;
  rows: number;
}

/** Write `<dir>/<name>.xlsx` from the given rows. */
export async function exportListings(
  rows: ListingRecord[],
  dir: string,
  name = 'listings',
  { sheetName }: { sheetName?: string } = {},
): Promise<ExportResult> {
  const xlsx = join(dir, `${name}.xlsx`);
  await exportXlsx(rows, xlsx, { sheetName: sheetName ?? basename(name) });
  return { xlsx, rows: rows.length };
}
