// SPDX-License-Identifier: AGPL-3.0-only
import { inflateRawSync } from 'node:zlib';

// Just enough of the zip format to read one small file out of an RM 2.3 backup: the central
// directory, then the entry's local header and its stored or deflated bytes. No zip64, no
// encryption; RM 2.3 wrote neither.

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
