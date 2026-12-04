/**
 * Writing a real .xlsx, not a CSV with a spreadsheet extension.
 *
 * The point of the second format is that numbers arrive as numbers: a price
 * written as text cannot be summed, sorted or filtered by range, which is most
 * of what anyone opens a spreadsheet to do. So each cell is typed from
 * `FIELDS`, and the header row is frozen and filtered so 19,000 rows are
 * navigable on arrival.
 *
 * Excel's hard limits are enforced here rather than discovered later as a
 * "file is corrupt" dialog:
 *   - 32,767 characters per cell. Descriptions exceed this, so they are cut
 *     with an ellipsis instead of producing an unopenable file.
 *   - 1,048,576 rows per sheet.
 *   - XML 1.0 forbids most control characters, and scraped descriptions do
 *     contain them.
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { zip } from './zip.ts';
import { FIELDS, type Field, type FieldKind, type ListingRecord } from '../fields.ts';

export const MAX_CELL_CHARS = 32_767;
export const MAX_ROWS = 1_048_576;

/** Column reference: 1 -> A, 26 -> Z, 27 -> AA. */
export function columnName(index: number): string {
  if (!Number.isInteger(index) || index < 1) throw new Error(`bad column index ${index}`);
  let n = index;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/**
 * Escape text for XML and drop what XML 1.0 cannot represent.
 *
 * Control characters below 0x20 other than tab, newline and carriage return
 * are illegal even escaped; a single one anywhere in the file makes Excel
 * refuse to open it. Lone surrogates are dropped for the same reason.
 */
export function xmlText(value: unknown): string {
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?:[^\ud800-\udbff]|^)[\udc00-\udfff]/g, (m) =>
      m.length === 2 ? (m[0] as string) : '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function truncate(text: unknown, max = MAX_CELL_CHARS): string {
  const s = String(text);
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** One `<c>` element, typed so the value behaves as itself in the sheet. */
export function cell(ref: string, value: unknown, kind: FieldKind, { styleIndex = 0 }: { styleIndex?: number } = {}): string {
  const style = styleIndex ? ` s="${styleIndex}"` : '';
  if (value === null || value === undefined || value === '') return '';

  if (kind === 'number') {
    const n = typeof value === 'number' ? value : Number(value);
    // A non-finite number has no XML representation; keep the information by
    // falling back to text rather than writing an empty cell.
    if (Number.isFinite(n)) return `<c r="${ref}"${style}><v>${n}</v></c>`;
    return `<c r="${ref}"${style} t="inlineStr"><is><t>${xmlText(String(value))}</t></is></c>`;
  }

  if (kind === 'boolean') {
    if (typeof value !== 'boolean') return '';
    return `<c r="${ref}"${style} t="b"><v>${value ? 1 : 0}</v></c>`;
  }

  const text = kind === 'list'
    ? (Array.isArray(value) ? value : [value]).join(' | ')
    : String(value);
  if (text === '') return '';
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlText(truncate(text))}</t></is></c>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

/** Two styles: 0 is the default, 1 is the bold header. */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const workbookXml = (sheetName: string): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${xmlText(sheetName)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

/** A sheet name Excel will accept: 31 chars, no []:*?/\ and not blank. */
export function safeSheetName(name: unknown): string {
  const cleaned = String(name ?? '').replace(/[[\]:*?/\\]/g, '-').slice(0, 31).trim();
  return cleaned === '' ? 'Sheet1' : cleaned;
}

/** Guessed column widths: enough to read a header without hiding long text. */
function columnWidths(fields: readonly Field[]): string {
  const cols = fields.map((f, i) => {
    const base = Math.max(10, Math.min(42, f.label.length + 4));
    const width = f.name === 'description' || f.name === 'imageUrls' || f.name === 'url' ? 48 : base;
    return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
  });
  return `<cols>${cols.join('')}</cols>`;
}

export function sheetXml(rows: ListingRecord[], fields: readonly Field[] = FIELDS): string {
  if (rows.length + 1 > MAX_ROWS) {
    throw new Error(
      `xlsx: ${rows.length} rows plus a header is past Excel's ${MAX_ROWS} row limit for one sheet`,
    );
  }

  const lastCol = columnName(fields.length);
  const header = fields
    .map((f, i) => cell(`${columnName(i + 1)}1`, f.label, 'string', { styleIndex: 1 }))
    .join('');

  const body = rows.map((row, r) => {
    const rowNum = r + 2;
    const cells = fields
      .map((f, i) => cell(`${columnName(i + 1)}${rowNum}`, row?.[f.name], f.kind))
      .join('');
    return `<row r="${rowNum}">${cells}</row>`;
  });

  const dimension = `<dimension ref="A1:${lastCol}${Math.max(1, rows.length + 1)}"/>`;
  // Frozen header, and an autofilter so the sheet is usable at 19,000 rows.
  const views = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  const filter = `<autoFilter ref="A1:${lastCol}${Math.max(1, rows.length + 1)}"/>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${dimension}${views}${columnWidths(fields)}<sheetData><row r="1">${header}</row>${body.join('')}</sheetData>${filter}</worksheet>`;
}

export interface XlsxOptions {
  sheetName?: string;
  fields?: readonly Field[];
  date?: Date;
}

/** The .xlsx file as a Buffer. */
export function buildXlsx(rows: ListingRecord[], { sheetName = 'Listings', fields = FIELDS, date }: XlsxOptions = {}): Buffer {
  return zip([
    { name: '[Content_Types].xml', data: CONTENT_TYPES },
    { name: '_rels/.rels', data: ROOT_RELS },
    { name: 'xl/workbook.xml', data: workbookXml(safeSheetName(sheetName)) },
    { name: 'xl/_rels/workbook.xml.rels', data: WORKBOOK_RELS },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml(rows, fields) },
  ], { date });
}

export async function exportXlsx(rows: ListingRecord[], path: string, options: XlsxOptions = {}): Promise<number> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buildXlsx(rows, options));
  return rows.length;
}
