// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A small reader for the BSON files `mongodump` writes (L11): one document after another. It
 * reads the types the old live.axti.me used; anything else is an error, so nothing is silently
 * misread. ObjectIds become their 24-character hex, dates become epoch ms, int64 becomes a
 * number, and binary data a Buffer.
 *
 * @param {Buffer} buf A whole `.bson` file.
 * @returns {Generator<Record<string, any>>}
 */
export function* readBson(buf) {
  let offset = 0;
  while (offset < buf.length) {
    if (offset + 5 > buf.length) throw new Error('BSON file ends in the middle of a document');
    const length = buf.readInt32LE(offset);
    if (length < 5 || offset + length > buf.length) throw new Error('Damaged BSON document');
    yield/** @type {Record<string, any>} */ (readDocument(buf, offset, false));
    offset += length;
  }
}

/**
 * @param {Buffer} buf
 * @param {number} start
 * @param {boolean} isArray
 * @returns {Record<string, any> | any[]}
 */
function readDocument(buf, start, isArray) {
  const end = start + buf.readInt32LE(start) - 1;
  if (buf[end] !== 0) throw new Error('Damaged BSON document');
  /** @type {Record<string, any>} */
  const out = {};
  let i = start + 4;
  while (i < end) {
    const type = buf[i++];
    const nameEnd = buf.indexOf(0, i);
    if (nameEnd < 0 || nameEnd >= end) throw new Error('Damaged BSON field name');
    const name = buf.toString('utf8', i, nameEnd);
    i = nameEnd + 1;
    switch (type) {
      case 0x01:
        out[name] = buf.readDoubleLE(i);
        i += 8;
        break;
      case 0x02: {
        const size = buf.readInt32LE(i);
        out[name] = buf.toString('utf8', i + 4, i + 4 + size - 1);
        i += 4 + size;
        break;
      }
      case 0x03:
      case 0x04: {
        out[name] = readDocument(buf, i, type === 0x04);
        i += buf.readInt32LE(i);
        break;
      }
      case 0x05: {
        const size = buf.readInt32LE(i);
        out[name] = Buffer.from(buf.subarray(i + 5, i + 5 + size));
        i += 5 + size;
        break;
      }
      case 0x07:
        out[name] = buf.toString('hex', i, i + 12);
        i += 12;
        break;
      case 0x08:
        out[name] = buf[i] === 1;
        i += 1;
        break;
      case 0x09:
        out[name] = Number(buf.readBigInt64LE(i));
        i += 8;
        break;
      case 0x0a:
        out[name] = null;
        break;
      case 0x10:
        out[name] = buf.readInt32LE(i);
        i += 4;
        break;
      case 0x12:
        out[name] = Number(buf.readBigInt64LE(i));
        i += 8;
        break;
      default:
        throw new Error(`BSON type 0x${type.toString(16)} is not supported`);
    }
  }
  return isArray ? Object.values(out) : out;
}
