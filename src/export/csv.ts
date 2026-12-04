/**
 * CSV, with the two things that break spreadsheets when opened by double-click.
 *
 * Columns come from `FIELDS`, not from the first row's keys, so the layout is
 * stable across runs and across vehicle types.
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { FIELDS, type Field, type FieldKind, type ListingRecord } from '../fields.ts';

/**
 * One CSV cell.
 *
 * Quoting covers comma, quote, CR and LF -- descriptions contain all four.
 * The leading-apostrophe guard is for formula injection: a cell beginning
 * `=`, `+`, `-` or `@` is executed as a formula by Excel and Sheets on open,
 * and this data is seller-supplied free text. Since CSV carries no types, the
 * prefix is the only defence available in this format; the XLSX export instead
 * writes such values as explicit text cells.
 */
export function csvCell(value: unknown, kind: FieldKind = 'string'): string {
  if (value === null || value === undefined) return '';

  let s: string;
  if (kind === 'list') s = (Array.isArray(value) ? value : [value]).join(' | ');
  else if (kind === 'boolean') s = typeof value === 'boolean' ? String(value) : '';
  else s = String(value);

  if (s === '') return '';
  // Numbers are never user text, so they are never prefixed.
  if (kind !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(rows: ListingRecord[], fields: readonly Field[] = FIELDS): string {
  const header = fields.map((f) => csvCell(f.label)).join(',');
  const body = rows.map((row) => fields.map((f) => csvCell(row?.[f.name], f.kind)).join(','));
  // A BOM so Excel on Windows reads the accents in "Sélectionnez" as UTF-8
  // rather than as Latin-1 mojibake.
  return `﻿${[header, ...body].join('\r\n')}\r\n`;
}

export async function exportCsv(rows: ListingRecord[], path: string, fields: readonly Field[] = FIELDS): Promise<number> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buildCsv(rows, fields), 'utf8');
  return rows.length;
}
