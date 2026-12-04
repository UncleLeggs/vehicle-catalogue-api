import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  columnName, xmlText, truncate, cell, sheetXml, buildXlsx, safeSheetName,
  MAX_CELL_CHARS,
} from '../src/export/xlsx.ts';
import { crc32, dosDateTime, zip } from '../src/export/zip.ts';
import { FIELDS } from '../src/fields.ts';

/** Whether an external CLI tool is on PATH. These tests use `unzip`/`xmllint`
 *  as independent oracles; when they are absent (a bare clone, some CI images)
 *  the test skips rather than failing on ENOENT. CI installs both so they run.
 *  Only a missing binary (ENOENT) counts as "not available" -- a nonzero probe
 *  exit still means the tool is there. */
function have(cmd: string, args: string[]): boolean {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}
const HAVE_UNZIP = have('unzip', ['-v']);
const HAVE_XMLLINT = have('xmllint', ['--version']);
import type { ListingRecord } from '../src/fields.ts';

test('column references continue past Z', () => {
  // 39 columns means the sheet reaches AM. Getting this wrong produces a file
  // Excel refuses to open, with no indication which cell is at fault.
  assert.equal(columnName(1), 'A');
  assert.equal(columnName(26), 'Z');
  assert.equal(columnName(27), 'AA');
  assert.equal(columnName(28), 'AB');
  assert.equal(columnName(52), 'AZ');
  assert.equal(columnName(53), 'BA');
  assert.equal(columnName(FIELDS.length), 'AM');
});

test('a column index below 1 is refused, not silently empty', () => {
  for (const bad of [0, -1, 1.5]) assert.throws(() => columnName(bad), /bad column index/);
});

test('crc32 matches the known check value', () => {
  // The standard check: CRC-32 of "123456789" is 0xCBF43926. A wrong table or
  // a sign error here yields an archive every unzipper calls corrupt.
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
});

test('a pre-1980 date clamps instead of wrapping into the future', () => {
  // DOS dates count from 1980 in 7 bits. 1970 would go negative and wrap.
  const { date } = dosDateTime(new Date('1970-01-01T00:00:00Z'));
  assert.ok(date >= 0, `got ${date}`);
  assert.equal((date >> 9) & 0x7f, 0);
});

test('control characters are stripped, because XML cannot hold them', () => {
  // Scraped descriptions do contain them, and one anywhere in the file makes
  // Excel refuse the whole workbook rather than skip the cell.
  const out = xmlText('a\u0000b\u0008c\u001fd');
  assert.equal(out, 'abcd');
  // Tab, newline and carriage return are legal and must survive.
  assert.equal(xmlText('a\tb\nc\rd'), 'a\tb\nc\rd');
});

test('the five XML metacharacters that matter are escaped', () => {
  assert.equal(xmlText('a & b'), 'a &amp; b');
  assert.equal(xmlText('<tag>'), '&lt;tag&gt;');
});

test('a lone surrogate is dropped rather than written', () => {
  // A description cut mid-emoji leaves one half of a pair, which is not valid
  // XML. A real pair must survive intact.
  assert.equal(xmlText('a\ud800b'), 'ab');
  assert.equal(xmlText('ok \u{1f697} car'), 'ok \u{1f697} car');
});

test('an over-long cell is truncated to what Excel accepts', () => {
  const long = 'x'.repeat(MAX_CELL_CHARS + 500);
  const out = truncate(long);
  assert.equal(out.length, MAX_CELL_CHARS);
  assert.ok(out.endsWith('…'), 'should mark that it was cut');
  // A string at the limit is left exactly alone.
  assert.equal(truncate('y'.repeat(MAX_CELL_CHARS)).length, MAX_CELL_CHARS);
});

test('a number is written as a number, not as text', () => {
  // The whole reason for the second format. A price written as inlineStr
  // cannot be summed, sorted or range-filtered.
  const c = cell('D2', 19890, 'number');
  assert.match(c, /<v>19890<\/v>/);
  assert.doesNotMatch(c, /inlineStr/);
});

test('zero is a price, not a missing value', () => {
  // `if (!value)` here would blank every free listing and every 0 km reading.
  assert.match(cell('D2', 0, 'number'), /<v>0<\/v>/);
});

test('a non-finite number keeps its information as text', () => {
  // NaN and Infinity have no XML number form; writing nothing would lose the
  // fact that the source said something.
  assert.match(cell('D2', NaN, 'number'), /inlineStr/);
});

test('a boolean is a real boolean cell', () => {
  assert.match(cell('E2', true, 'boolean'), /t="b"><v>1<\/v>/);
  assert.match(cell('E2', false, 'boolean'), /t="b"><v>0<\/v>/);
  // Not a boolean -> empty, rather than coercing "yes" to true.
  assert.equal(cell('E2', 'yes', 'boolean'), '');
});

test('null and undefined produce no cell at all', () => {
  for (const kind of ['string', 'number', 'boolean', 'list'] as const) {
    assert.equal(cell('A2', null, kind), '');
    assert.equal(cell('A2', undefined, kind), '');
  }
});

test('a list is flattened to one readable cell', () => {
  assert.match(cell('F2', ['abs', 'gps'], 'list'), /abs \| gps/);
});

test('leading and trailing spaces are preserved', () => {
  // Without xml:space="preserve" Excel trims them, which silently edits data.
  assert.match(cell('A2', '  padded  ', 'string'), /xml:space="preserve"/);
});

test('the sheet freezes and filters its header row', () => {
  // At 19,000 rows an unfrozen, unfiltered sheet is unusable on open.
  const xml = sheetXml([], FIELDS);
  assert.match(xml, /state="frozen"/);
  assert.match(xml, /<autoFilter ref="A1:AM1"\/>/);
});

test('the header is bold and dimensioned to the real data', () => {
  const xml = sheetXml([{ id: 1, priceEur: 100 }], FIELDS);
  assert.match(xml, /<c r="A1" s="1"/);
  assert.match(xml, /<dimension ref="A1:AM2"\/>/);
});

test('more rows than a sheet can hold is refused, not written', () => {
  // A silently truncated 1,048,577th row is a data-loss bug; the error names
  // the limit so the caller can split instead.
  const rows = Array.from({ length: 1_048_576 }, () => ({}) as ListingRecord);
  assert.throws(() => sheetXml(rows, FIELDS), /row limit/);
});

test('a sheet name Excel would reject is made safe', () => {
  assert.equal(safeSheetName('a/b:c*d?e[f]g'), 'a-b-c-d-e-f-g');
  assert.equal(safeSheetName(''), 'Sheet1');
  assert.equal(safeSheetName(null), 'Sheet1');
  assert.equal(safeSheetName('x'.repeat(40)).length, 31);
});

test('the workbook is a valid zip holding the six required parts', (t) => {
  if (!HAVE_UNZIP) return t.skip('unzip not available');
  const buf = buildXlsx([{ id: 1, make: 'Indian', priceEur: 19890 }], { sheetName: 'moto' });
  assert.equal(buf.subarray(0, 2).toString(), 'PK');

  const dir = mkdtempSync(join(tmpdir(), 'luxauto-xlsx-'));
  const file = join(dir, 'out.xlsx');
  writeFileSync(file, buf);

  const listing = execFileSync('unzip', ['-l', file], { encoding: 'utf8' });
  for (const part of [
    '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml',
  ]) {
    assert.ok(listing.includes(part), `missing ${part}`);
  }
  // `unzip -t` verifies every entry's CRC, which is the real test of the
  // headers: a wrong length or checksum passes a listing and fails here.
  const tested = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
  assert.match(tested, /No errors detected/);
});

test('every part of the workbook is well-formed XML', (t) => {
  if (!HAVE_UNZIP || !HAVE_XMLLINT) return t.skip('unzip/xmllint not available');
  const buf = buildXlsx([{ id: 1, description: 'café & <b>bold</b>\u0000' }]);
  const dir = mkdtempSync(join(tmpdir(), 'luxauto-xml-'));
  const file = join(dir, 'out.xlsx');
  writeFileSync(file, buf);
  // unzip reads [ ] as a glob, so the content-types part needs them escaped.
  for (const part of ['xl/worksheets/sheet1.xml', 'xl/workbook.xml', 'xl/styles.xml', '\\[Content_Types\\].xml']) {
    const xml = execFileSync('unzip', ['-p', file, part], { encoding: 'utf8' });
    // xmllint is the arbiter rather than a regex: it would catch an unescaped
    // ampersand or an unclosed tag that a substring check would miss.
    execFileSync('xmllint', ['--noout', '-'], { input: xml });
  }
});

test('an empty export is still a valid workbook', (t) => {
  if (!HAVE_UNZIP) return t.skip('unzip not available');
  // The case a failed crawl produces. It must open and show headers, not
  // error.
  const buf = buildXlsx([]);
  const dir = mkdtempSync(join(tmpdir(), 'luxauto-empty-'));
  const file = join(dir, 'empty.xlsx');
  writeFileSync(file, buf);
  assert.match(execFileSync('unzip', ['-t', file], { encoding: 'utf8' }), /No errors detected/);
});

test('a stored entry is used when deflate would make it bigger', () => {
  // Tiny parts inflate under deflate; storing them keeps the archive honest
  // and still valid.
  const buf = zip([{ name: 'a.txt', data: 'x' }]);
  assert.equal(buf.readUInt16LE(8), 0, 'expected method 0 (stored)');
});
