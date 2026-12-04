/**
 * A minimal ZIP writer, because an .xlsx is a ZIP of XML parts.
 *
 * Written rather than installed to keep this crawler's "no runtime
 * dependencies" property: Node already ships DEFLATE in `node:zlib`, and the
 * subset of ZIP that Excel reads is small and fully specified. Only what is
 * needed is implemented -- stored or deflated entries, no encryption, no
 * Zip64, no streaming -- and the limits that follow from that are enforced
 * rather than left to corrupt a file silently.
 */

import { deflateRawSync } from 'node:zlib';

/** Standard CRC-32 (the polynomial ZIP uses), table built once. */
const CRC_TABLE = ((): Int32Array => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

export function crc32(buf: Buffer | Uint8Array): number {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (CRC_TABLE[(c ^ buf[i]!) & 0xff] as number) ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** DOS date/time. Before 1980 is unrepresentable, so it clamps rather than wrapping. */
export function dosDateTime(date: Date = new Date()): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f),
    date: (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f),
  };
}

const MAX_ENTRY = 0xfffffffe; // Zip64 is not implemented; refuse rather than overflow.

export interface ZipEntry {
  name: string;
  data: string | Buffer;
}

/**
 * Build a ZIP archive from `[{ name, data }]`.
 *
 * `data` may be a string or Buffer. Entries are deflated unless that makes
 * them bigger, which happens with tiny XML parts.
 */
export function zip(entries: ZipEntry[], { date = new Date() }: { date?: Date } = {}): Buffer {
  const { time, date: dosDate } = dosDateTime(date);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');

    if (raw.length > MAX_ENTRY) {
      throw new Error(
        `zip: "${entry.name}" is ${raw.length} bytes, past the 4GB limit of non-Zip64 ZIP`,
      );
    }

    const deflated = raw.length ? deflateRawSync(raw, { level: 6 }) : Buffer.alloc(0);
    const useDeflate = raw.length > 0 && deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);        // version needed
    local.writeUInt16LE(0x0800, 6);    // bit 11: names and comments are UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);        // no extra field
    name.copy(local, 30);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);      // version made by
    central.writeUInt16LE(20, 6);      // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);      // extra
    central.writeUInt16LE(0, 32);      // comment
    central.writeUInt16LE(0, 34);      // disk number
    central.writeUInt16LE(0, 36);      // internal attrs
    central.writeUInt32LE(0, 38);      // external attrs
    central.writeUInt32LE(offset, 42); // offset of local header
    name.copy(central, 46);

    locals.push(local, body);
    centrals.push(central);
    offset += local.length + body.length;
  }

  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);                   // this disk
  end.writeUInt16LE(0, 6);                   // disk with central dir
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);             // central dir offset
  end.writeUInt16LE(0, 20);                  // comment length

  return Buffer.concat([...locals, centralDir, end]);
}
