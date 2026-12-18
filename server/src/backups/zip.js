// SPDX-License-Identifier: AGPL-3.0-only
import { promisify } from 'node:util';
import { crc32, deflateRaw, inflateRawSync } from 'node:zlib';

const deflate = promisify(deflateRaw);

// Just enough of the zip format to read one small file out of an RM 2.3 backup: the central
// directory, then the entry's local header and its stored or deflated bytes. No zip64, no
// encryption; RM 2.3 wrote neither. And a writer for the plain zips live builds itself (timer
// captures are kept as a zip live rebuilt from what it checked, L33).

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The most an entry may unpack to, so a hostile zip can't fill memory. */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

/**
 * The names of the zip's entries and where their headers are.
 * @param {Buffer} zip
 * @returns {{ name: string, method: number, compressedSize: number, size: number, offset: number }[]}
 */
export function zipEntries(zip) {
  // The end record is in the last 22 bytes plus a comment of at most 64 KiB.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not a zip file (no end of central directory)');
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== CENTRAL) {
      throw new Error('Damaged zip file (bad central directory)');
    }
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    entries.push({
      name: zip.toString('utf8', at + 46, at + 46 + nameLength),
      method: zip.readUInt16LE(at + 10),
      compressedSize: zip.readUInt32LE(at + 20),
      size: zip.readUInt32LE(at + 24),
      offset: zip.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/**
 * The bytes of the first entry whose file name (ignoring folders) is `baseName`, or null.
 * @param {Buffer} zip
 * @param {string} baseName
 * @returns {Buffer | null}
 */
export function readZipEntry(zip, baseName) {
  const entry = zipEntries(zip).find((e) => e.name.split('/').pop() === baseName);
  if (!entry) return null;
  const at = entry.offset;
  if (at + 30 > zip.length || zip.readUInt32LE(at) !== LOCAL) {
    throw new Error('Damaged zip file (bad local header)');
  }
  const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
  const data = zip.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new Error('Damaged zip file (cut short)');
  if (entry.size > MAX_ENTRY_BYTES) throw new Error(`${baseName} is too large`);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
  throw new Error(`${baseName} uses a compression method this reader doesn't know`);
}

/**
 * A new zip of `files` (name → bytes), each deflated unless `store` names it, with no comment,
 * no extra fields and no timestamps: only what is listed goes in.
 * @param {[string, Uint8Array][]} files In this order.
 * @param {{ store?: Set<string> }} [options] Names kept as they are (already compressed).
 * @returns {Promise<Buffer>} Packed in zlib's thread pool, off the main thread.
 */
export async function writeZip(files, { store = new Set() } = {}) {
  /** @type {Buffer[]} */
  const parts = [];
  /** @type {Buffer[]} */
  const centrals = [];
  let offset = 0;
  for (const [name, contents] of files) {
    const data = Buffer.from(contents.buffer, contents.byteOffset, contents.byteLength);
    const method = store.has(name) ? 0 : 8;
    const packed = method === 0 ? data : await deflate(data);
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL, 0);
    local.writeUInt16LE(20, 4); // version needed: 2.0
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0x0021, 12); // 1980-01-01: no real time is kept
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
