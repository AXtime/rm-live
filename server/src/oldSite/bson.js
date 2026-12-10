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
  const size = buf.readInt32LE(start);
  const end = start + size - 1;
  if (size < 5 || end >= buf.length || buf[end] !== 0) throw new Error('Damaged BSON document');
  /** Each value must end inside this document. @param {number} at */
  const within = (at) => {
    if (at > end) throw new Error('Damaged BSON document: a value runs past its end');
    return at;
  };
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
        within(i + 8);
        out[name] = buf.readDoubleLE(i);
        i += 8;
        break;
      case 0x02: {
        const length = buf.readInt32LE(within(i + 4) - 4);
        const stop = within(i + 4 + length);
        if (length < 1 || buf[stop - 1] !== 0) throw new Error('Damaged BSON string');
        out[name] = buf.toString('utf8', i + 4, stop - 1);
        i = stop;
        break;
      }
      case 0x03:
      case 0x04: {
        const length = buf.readInt32LE(within(i + 4) - 4);
        within(i + length);
        out[name] = readDocument(buf, i, type === 0x04);
        i += length;
        break;
      }
      case 0x05: {
        const length = buf.readInt32LE(within(i + 5) - 5);
        if (length < 0) throw new Error('Damaged BSON binary');
        const stop = within(i + 5 + length);
        out[name] = Buffer.from(buf.subarray(i + 5, stop));
        i = stop;
        break;
      }
      case 0x07:
        out[name] = buf.toString('hex', i, within(i + 12));
        i += 12;
        break;
      case 0x08:
        within(i + 1);
        out[name] = buf[i] === 1;
        i += 1;
        break;
      case 0x09:
      case 0x12:
        within(i + 8);
        out[name] = Number(buf.readBigInt64LE(i));
        i += 8;
        break;
      case 0x0a:
        out[name] = null;
        break;
      case 0x10:
        within(i + 4);
        out[name] = buf.readInt32LE(i);
        i += 4;
        break;
      default:
        throw new Error(`BSON type 0x${type.toString(16)} is not supported`);
    }
  }
  if (i !== end) throw new Error('Damaged BSON document: its fields don’t fill it');
  return isArray ? Object.values(out) : out;
}
