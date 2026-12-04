/** Both export formats, written side by side from one set of rows. */

import { basename, join } from 'node:path';
import { exportCsv } from './csv.ts';
import { exportXlsx } from './xlsx.ts';
import type { ListingRecord } from '../fields.ts';

export { exportCsv, buildCsv, csvCell } from './csv.ts';
export { exportXlsx, buildXlsx, sheetXml, cell, columnName, xmlText, safeSheetName } from './xlsx.ts';

export interface ExportResult {
  csv: string;
  xlsx: string;
  rows: number;
}

/**
 * Write `<dir>/<name>.csv` and `<dir>/<name>.xlsx`.
 *
 * Both formats always, rather than a `--format` flag: they are for different
 * jobs -- CSV to pipe into something else, XLSX to open and read -- and
 * writing the second costs a fraction of a second against hours of crawling.
 */
export async function exportBoth(
  rows: ListingRecord[],
  dir: string,
  name = 'listings',
  { sheetName }: { sheetName?: string } = {},
): Promise<ExportResult> {
  const csv = join(dir, `${name}.csv`);
  const xlsx = join(dir, `${name}.xlsx`);
  await exportCsv(rows, csv);
  await exportXlsx(rows, xlsx, { sheetName: sheetName ?? basename(name) });
  return { csv, xlsx, rows: rows.length };
}
