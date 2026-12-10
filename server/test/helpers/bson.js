// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Write documents as BSON, like `mongodump` (tests of the L11 import). Strings of 24 hex
 * characters under a key ending in `_id`, `club` or `event` become ObjectIds; Date objects
 * become dates; integers int32; other numbers doubles.
 * @param {Record<string, any>[]} docs
 * @returns {Buffer}
 */
export function writeBson(docs) {
  return Buffer.concat(docs.map((d) => doc(d)));
}

const OID_KEYS = /(^_id$|^club$|^event$)/;

/** @param {Record<string, any> | any[]} value @returns {Buffer} */
function doc(value) {
  const parts = [];
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v])
    : Object.entries(value);
  for (const [key, v] of entries) {
    const name = Buffer.concat([Buffer.from(key, 'utf8'), Buffer.from([0])]);
    if (v === null || v === undefined) parts.push(Buffer.from([0x0a]), name);
    else if (typeof v === 'string' && OID_KEYS.test(key) && /^[0-9a-f]{24}$/.test(v)) {
      parts.push(Buffer.from([0x07]), name, Buffer.from(v, 'hex'));
    } else if (typeof v === 'string') {
      const s = Buffer.from(v, 'utf8');
      const len = Buffer.alloc(4);
      len.writeInt32LE(s.length + 1);
      parts.push(Buffer.from([0x02]), name, len, s, Buffer.from([0]));
    } else if (typeof v === 'boolean')
      parts.push(Buffer.from([0x08]), name, Buffer.from([v ? 1 : 0]));
    else if (v instanceof Date) {
      const b = Buffer.alloc(8);
      b.writeBigInt64LE(BigInt(v.getTime()));
      parts.push(Buffer.from([0x09]), name, b);
    } else if (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 2 ** 31) {
      const b = Buffer.alloc(4);
      b.writeInt32LE(v);
      parts.push(Buffer.from([0x10]), name, b);
    } else if (typeof v === 'number') {
      const b = Buffer.alloc(8);
      b.writeDoubleLE(v);
      parts.push(Buffer.from([0x01]), name, b);
    } else if (typeof v === 'object') {
      parts.push(Buffer.from([Array.isArray(v) ? 0x04 : 0x03]), name, doc(v));
    } else throw new Error(`Can't write ${typeof v}`);
  }
  const body = Buffer.concat(parts);
  const len = Buffer.alloc(4);
  len.writeInt32LE(body.length + 5);
  return Buffer.concat([len, body, Buffer.from([0])]);
}
