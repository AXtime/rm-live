// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { crc32, inflateRaw } from 'node:zlib';
import { HttpError } from '../api/errors.js';
import { writeZip } from '../backups/zip.js';

const inflate = promisify(inflateRaw);

// What a timer capture may hold, checked before anything is kept (L33; Chris, 2026-12-18: "how
// can we make live's endpoint secure where a bad actor can't upload a bad payload or infected
// zip?"). A send needs a paired club's key now, but a key can leak, so every upload is also:
//
// 1. opened in memory with a strict reader: only the files the mode expects, flat names, no
//    links or folders, no encryption or zip64, a small file count, every entry's size and CRC
//    as declared, and a cap on how far it all unpacks (no zip bombs);
// 2. read through completely: each `.axtcap` line by line, each JSON file as JSON, and an
//    event-day recording's `start.db` opened read-only in SQLite's defensive mode and checked;
// 3. rebuilt: live keeps a new zip it writes itself from what it read (JSON written again,
//    base64 decoded and encoded again, the database copied with VACUUM INTO), so nothing the
//    sender packed around or between the data (hidden bytes, odd zip tricks) is kept.
//
// Unpacking and packing run in zlib's thread pool and the database in a worker thread, so a
// large recording doesn't hold up every club's live results on the main thread.
//
// The RM side of this format: axtime-rm `server/src/hardware/capture.js` (.axtcap) and
// `server/src/services/recording.js` (.axtrec). This file reads them anew; it shares no code.

/** Most entries a capture's zip may list (an event day: several `.axtcap` files). */
export const MAX_ENTRIES = 24;

/** Most `.axtcap` files in an event day's zip. */
const MAX_EVENT_DAY_CAPTURES = 20;

/**
 * How far one send may unpack in all, per mode. A 5 MB zip of `.axtcap` text unpacks to about
 * four times that; a recording's `start.db` packs well too.
 */
export const MAX_UNPACKED = {
  capture: 40 * 1024 * 1024,
  recording: 128 * 1024 * 1024,
};

/** How deep JSON may nest: RM's files go a few levels down. */
const MAX_DEPTH = 32;

/** JSON files up to this size are written again indented, as RM writes them; larger, compact. */
const PRETTY_BYTES = 256 * 1024;

/** Most characters in an `.axtcap` header, and in one marker line. */
const MAX_HEADER_CHARS = 16 * 1024;
const MAX_MARKER_CHARS = 4 * 1024;

/** A flat file name: letters, digits, dot, dash and underscore, not starting with a dot. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/**
 * A 415 that says what is wrong with the upload.
 * @param {string} why
 * @param {boolean} recording
 */
const refused = (why, recording) =>
  new HttpError(
    'validation',
    recording
      ? `The recording must be a zip holding an event-day recording: ${why}`
      : `The capture must be a zip of timer recordings: ${why}`,
    { status: 415 },
  );

/**
 * The zip's files, read strictly. Throws an Error naming the first problem.
 * @param {Buffer} zip
 * @param {{ maxEntries: number, budget: { left: number } }} limits `budget.left` is how many
 *   unpacked bytes may still come; it goes down as entries are read.
 * @returns {Promise<Map<string, Buffer>>} In the zip's order.
 */
export async function readZipStrict(zip, { maxEntries, budget }) {
  if (zip.length < 22 || zip.readUInt32LE(0) !== LOCAL) throw new Error('this is not a zip');
  // The end record, with no comment: the zips RM writes have none.
  const end = zip.length - 22;
  if (zip.readUInt32LE(end) !== EOCD) throw new Error('the zip has a comment or is damaged');
  const disk = zip.readUInt16LE(end + 4);
  const dirDisk = zip.readUInt16LE(end + 6);
  const onDisk = zip.readUInt16LE(end + 8);
  const count = zip.readUInt16LE(end + 10);
  const dirSize = zip.readUInt32LE(end + 12);
  const dirAt = zip.readUInt32LE(end + 16);
  if (disk !== 0 || dirDisk !== 0 || onDisk !== count) throw new Error('the zip is split');
  if (count === 0xffff || dirAt === 0xffffffff) throw new Error('the zip uses zip64');
  if (count === 0) throw new Error('the zip is empty');
  if (count > maxEntries) throw new Error(`the zip has more than ${maxEntries} files`);
  if (dirAt + dirSize !== end) throw new Error('the zip is damaged (central directory)');
  /** @type {Map<string, Buffer>} */
  const files = new Map();
  let at = dirAt;
  for (let n = 0; n < count; n++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== CENTRAL) {
      throw new Error('the zip is damaged (central directory)');
    }
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packedSize = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const unixMode = zip.readUInt32LE(at + 38) >>> 16;
    const localAt = zip.readUInt32LE(at + 42);
    const next = at + 46 + nameLength + extraLength + commentLength;
    if (next > end) throw new Error('the zip is damaged (central directory)');
    const nameBytes = zip.subarray(at + 46, at + 46 + nameLength);
    const name = nameBytes.toString('utf8');
    at = next;

    if (!SAFE_NAME.test(name)) throw new Error(`"${printable(name)}" is not a plain file name`);
    if (files.has(name)) throw new Error(`${name} is in the zip twice`);
    // Bit 0: encrypted; 6: strong encryption; 13: hidden central directory. Only data
    // descriptors (3) and UTF-8 names (11) are expected.
    if (flags & ~0x0808)
      throw new Error(`${name} is encrypted or uses zip features RM never writes`);
    if (method !== 0 && method !== 8) throw new Error(`${name} uses an unknown compression`);
    const type = unixMode & 0o170000;
    if (type !== 0 && type !== 0o100000) throw new Error(`${name} is a link or a folder`);
    if (size === 0xffffffff || packedSize === 0xffffffff) throw new Error('the zip uses zip64');
    if (size > budget.left) throw new Error('it unpacks to more than live takes');
    if (method === 0 && packedSize !== size) throw new Error(`${name} is damaged`);

    if (localAt + 30 > dirAt || zip.readUInt32LE(localAt) !== LOCAL) {
      throw new Error(`${name} is damaged (local header)`);
    }
    const localNameLength = zip.readUInt16LE(localAt + 26);
    const localExtraLength = zip.readUInt16LE(localAt + 28);
    if (
      zip.readUInt16LE(localAt + 8) !== method ||
      !zip.subarray(localAt + 30, localAt + 30 + localNameLength).equals(nameBytes)
    ) {
      throw new Error(`${name} is damaged (local header)`);
    }
    const dataAt = localAt + 30 + localNameLength + localExtraLength;
    if (dataAt + packedSize > dirAt) throw new Error(`${name} is damaged (cut short)`);
    const packed = zip.subarray(dataAt, dataAt + packedSize);
    let data;
    try {
      data =
        method === 0
          ? Buffer.from(packed)
          : await inflate(packed, { maxOutputLength: Math.max(1, size) });
    } catch {
      throw new Error(`${name} is damaged or unpacks to more than it says`);
    }
    if (data.length !== size || crc32(data) !== crc) throw new Error(`${name} is damaged`);
    budget.left -= size;
    files.set(name, data);
  }
  if (at !== end) throw new Error('the zip is damaged (central directory)');
  return files;
}

/** @param {string} s A name for an error message: no control characters, not too long. */
const printable = (s) => s.replace(/\p{Cc}/gu, '?').slice(0, 60);

const decoder = new TextDecoder('utf-8', { fatal: true });

/**
 * Text that must be UTF-8.
 * @param {Buffer} data
 * @param {string} name
 */
function utf8(data, name) {
  try {
    return decoder.decode(data);
  } catch {
    throw new Error(`${name} is not UTF-8 text`);
  }
}

/**
 * A JSON file, read and written again.
 * @param {Buffer} data
 * @param {string} name
 * @param {{ object?: boolean }} [options] it must be an object (not an array or a value)
 */
function rewriteJson(data, name, { object = false } = {}) {
  let value;
  try {
    value = JSON.parse(utf8(data, name));
  } catch (err) {
    throw err instanceof Error && /UTF-8/.test(err.message)
      ? err
      : new Error(`${name} is not valid JSON`);
  }
  if (object && (value === null || typeof value !== 'object' || Array.isArray(value))) {
    throw new Error(`${name} is not a JSON object`);
  }
  if (!object && (value === null || typeof value !== 'object')) {
    throw new Error(`${name} is not a JSON object or list`);
  }
  if (tooDeep(value)) throw new Error(`${name} nests deeper than RM writes`);
  // Compact when large: writing a large file indented could make it many times bigger.
  const text = data.length <= PRETTY_BYTES ? JSON.stringify(value, null, 2) : JSON.stringify(value);
  return { value, bytes: Buffer.from(`${text}\n`) };
}

/**
 * Whether a parsed JSON value nests deeper than `MAX_DEPTH` (checked without recursion).
 * @param {unknown} value
 */
function tooDeep(value) {
  /** @type {[unknown, number][]} */
  const stack = [[value, 0]];
  while (stack.length) {
    const [v, depth] = /** @type {[unknown, number]} */ (stack.pop());
    if (v === null || typeof v !== 'object') continue;
    if (depth >= MAX_DEPTH) return true;
    for (const child of Object.values(v)) stack.push([child, depth + 1]);
  }
  return false;
}

/** Standard base64 with its padding, as Node writes it. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Bytes from base64 that must be written exactly as Node writes it, encoded again.
 * @param {unknown} s
 */
function base64(s) {
  if (typeof s !== 'string' || !BASE64.test(s)) return null;
  return Buffer.from(s, 'base64').toString('base64');
}

/**
 * An `.axtcap` (JSON Lines: a header object, then reads `{t, b}`, writes `{t, o}` and markers
 * `{t, m: {kind}}`), read line by line and written again with only those fields.
 * @param {Buffer} data
 * @param {string} name
 * @returns {Buffer}
 */
export function rewriteCapture(data, name) {
  // Blank lines are skipped, as RM's reader does.
  const lines = utf8(data, name)
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim() !== '');
  if (lines.length === 0) throw new Error(`${name} is empty`);
  /** @param {number} i @param {string} why */
  const bad = (i, why) => new Error(`${name} line ${i + 1}: ${why}`);
  let header;
  if (/** @type {string} */ (lines[0]).length > MAX_HEADER_CHARS)
    throw bad(0, 'the header is too long');
  try {
    header = JSON.parse(/** @type {string} */ (lines[0]));
  } catch {
    throw bad(0, 'the header is not JSON');
  }
  if (header === null || typeof header !== 'object' || Array.isArray(header)) {
    throw bad(0, 'the header is not an object');
  }
  if (tooDeep(header)) throw bad(0, 'the header nests too deep');
  // Format 1 has no field; RM writes 2. Anything else is a format live doesn't know.
  if ('format' in header && header.format !== 1 && header.format !== 2) {
    throw bad(0, 'the header names a capture format live doesn’t know');
  }
  const device = header.device;
  // A recording from the live view may have no timer type (null).
  if (device !== null && !(typeof device === 'string' && /^[a-z0-9-]{1,60}$/.test(device))) {
    throw bad(0, 'the header names no timer type');
  }
  const out = [JSON.stringify(header)];
  for (let i = 1; i < lines.length; i++) {
    let entry;
    try {
      entry = JSON.parse(/** @type {string} */ (lines[i]));
    } catch {
      // A last line cut off mid-write (RM stopped while recording) is left out, as RM's
      // reader does; anywhere else it is an error.
      if (i === lines.length - 1 && data.at(-1) !== 0x0a) break;
      throw bad(i, 'not JSON');
    }
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw bad(i, 'not an object');
    }
    const t = entry.t;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) throw bad(i, 'no time (t)');
    if ('b' in entry) {
      const b = base64(entry.b);
      if (b === null) throw bad(i, 'the bytes (b) are not base64');
      out.push(JSON.stringify({ t, b }));
    } else if ('o' in entry) {
      const o = base64(entry.o);
      if (o === null) throw bad(i, 'the bytes (o) are not base64');
      out.push(JSON.stringify({ t, o }));
    } else if (
      entry.m !== null &&
      typeof entry.m === 'object' &&
      !Array.isArray(entry.m) &&
      typeof entry.m.kind === 'string' &&
      /^[A-Za-z0-9_.-]{1,60}$/.test(entry.m.kind)
    ) {
      const line = JSON.stringify({ t, m: entry.m });
      if (line.length > MAX_MARKER_CHARS || tooDeep(entry.m)) throw bad(i, 'the marker is too big');
      out.push(line);
    } else {
      throw bad(i, 'expected bytes read (b), bytes written (o) or a marker (m)');
    }
  }
  return Buffer.from(`${out.join('\n')}\n`);
}

/**
 * A JSON Lines file of objects (a recording's `inputs.jsonl`), each line written again.
 * @param {Buffer} data
 * @param {string} name
 */
function rewriteJsonLines(data, name) {
  const lines = utf8(data, name).split('\n');
  if (lines.at(-1) === '') lines.pop();
  return Buffer.from(
    lines
      .map((line, i) => {
        let value;
        try {
          value = JSON.parse(line);
        } catch {
          throw new Error(`${name} line ${i + 1}: not JSON`);
        }
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          throw new Error(`${name} line ${i + 1}: not an object`);
        }
        if (tooDeep(value)) throw new Error(`${name} line ${i + 1}: nests deeper than RM writes`);
        return `${JSON.stringify(value)}\n`;
      })
      .join(''),
  );
}

/**
 * A recording's `start.db`: an SQLite database in rollback-journal mode, opened read-only in
 * defensive mode with untrusted schema off, which must pass SQLite's own check and hold RM's
 * tables, then copied with `VACUUM INTO` (a fresh file with no free pages or leftover bytes), in
 * a worker thread (dbWorker.js). SQLite reads only files, so it goes to a private temporary
 * folder and is removed at once.
 * @param {Buffer} data
 * @returns {Promise<Buffer>}
 */
export async function rewriteDatabase(data) {
  if (data.length < 512 || data.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') {
    throw new Error('start.db is not an SQLite database');
  }
  const rawPage = data.readUInt16BE(16);
  const pageSize = rawPage === 1 ? 65536 : rawPage;
  if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0 || data.length % pageSize !== 0) {
    throw new Error('start.db is damaged');
  }
  // 1 = rollback journal, as VACUUM INTO writes; 2 (WAL) would need files that aren't here.
  if (data[18] !== 1 || data[19] !== 1) throw new Error('start.db is not a finished copy');
  const dir = await mkdtemp(path.join(tmpdir(), 'rmlive-capture-'));
  try {
    const source = path.join(dir, 'in.db');
    const target = path.join(dir, 'out.db');
    await writeFile(source, data, { mode: 0o600 });
    const answer = await new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./dbWorker.js', import.meta.url), {
        workerData: { source, target },
        // Enough for SQLite's page cache on a large database, not the whole heap.
        resourceLimits: { maxOldGenerationSizeMb: 64 },
      });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => {
        if (code !== 0) reject(new Error('start.db could not be checked'));
      });
    });
    if (!answer?.ok) throw new Error(String(answer?.message ?? 'start.db is damaged'));
    return await readFile(target);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * An `.axtrec` (a zip of `manifest.json`, `start.db`, `inputs.jsonl`, `end.json`), checked and
 * built again. Its manifest must say it was anonymized (RM Phase 17 keeps names off live).
 * @param {Buffer} data
 * @param {string} name
 * @param {{ left: number }} budget
 */
async function rewriteRecording(data, name, budget) {
  let inner;
  try {
    inner = await readZipStrict(data, { maxEntries: 4, budget });
  } catch (err) {
    throw new Error(`${name}: ${/** @type {Error} */ (err).message}`);
  }
  const allowed = new Set(['manifest.json', 'start.db', 'inputs.jsonl', 'end.json']);
  for (const entry of inner.keys()) {
    if (!allowed.has(entry)) throw new Error(`${name} holds ${entry}, which RM never writes`);
  }
  const manifestBytes = inner.get('manifest.json');
  const startDb = inner.get('start.db');
  if (!manifestBytes || !startDb) throw new Error(`${name} has no manifest.json or start.db`);
  const manifest = rewriteJson(manifestBytes, 'manifest.json', { object: true });
  // Only anonymized recordings may come here: names and contact details stay in the club's RM.
  if (manifest.value.anonymized !== true) {
    throw new Error(`${name} is not an anonymized recording (its manifest must say so)`);
  }
  /** @type {[string, Uint8Array][]} */
  const out = [
    ['manifest.json', manifest.bytes],
    ['start.db', await rewriteDatabase(startDb)],
  ];
  const inputs = inner.get('inputs.jsonl');
  if (inputs) out.push(['inputs.jsonl', rewriteJsonLines(inputs, 'inputs.jsonl')]);
  const endJson = inner.get('end.json');
  if (endJson) out.push(['end.json', rewriteJson(endJson, 'end.json').bytes]);
  return await writeZip(out);
}

/**
 * The upload checked and built again, or a 415 saying what is wrong. Which files a mode may hold:
 * - `guided`, `live`: one `<stem>.axtcap`, with `<stem>.truth.json` and `<stem>.report.json`
 *   when RM made them;
 * - `event-day`: one to 20 `.axtcap` files and `event-day.truth.json`;
 * - `recording`: one `.axtrec` and nothing else.
 * Any of the first two may hold RM's `README.txt`, which is left out: live writes its own.
 * @param {Buffer} data
 * @param {'guided' | 'live' | 'event-day' | 'recording'} mode
 * @param {{ readme: string }} about The text of live's own README.txt.
 * @returns {Promise<{ files: string[], zip: Buffer }>} the names kept, and the zip to keep
 */
export async function checkCapture(data, mode, { readme }) {
  const recording = mode === 'recording';
  const budget = { left: recording ? MAX_UNPACKED.recording : MAX_UNPACKED.capture };
  try {
    const files = await readZipStrict(data, { maxEntries: MAX_ENTRIES, budget });
    const names = [...files.keys()];
    /** @param {string} n */
    const unexpected = (n) => new Error(`${n} is not a file RM sends`);
    /** @type {[string, Uint8Array][]} */
    const out = [];
    /** @type {Set<string>} */
    const store = new Set();
    if (recording) {
      const recs = names.filter((n) => n.endsWith('.axtrec'));
      if (recs.length !== 1) throw new Error('it must hold one .axtrec recording');
      const other = names.find((n) => !n.endsWith('.axtrec'));
      if (other) throw unexpected(other);
      const name = /** @type {string} */ (recs[0]);
      out.push([
        name,
        await rewriteRecording(/** @type {Buffer} */ (files.get(name)), name, budget),
      ]);
      store.add(name);
    } else {
      const caps = names.filter((n) => n.endsWith('.axtcap'));
      if (caps.length === 0) throw new Error('it has no .axtcap recording');
      /** @type {Set<string>} */
      const side = new Set();
      if (mode === 'event-day') {
        if (caps.length > MAX_EVENT_DAY_CAPTURES) {
          throw new Error(`it has more than ${MAX_EVENT_DAY_CAPTURES} recordings`);
        }
        side.add('event-day.truth.json');
      } else {
        if (caps.length !== 1) throw new Error('it must hold one .axtcap recording');
        const stem = /** @type {string} */ (caps[0]).slice(0, -'.axtcap'.length);
        side.add(`${stem}.truth.json`).add(`${stem}.report.json`);
      }
      for (const name of names) {
        const bytes = /** @type {Buffer} */ (files.get(name));
        if (name.endsWith('.axtcap')) out.push([name, rewriteCapture(bytes, name)]);
        else if (side.has(name)) out.push([name, rewriteJson(bytes, name).bytes]);
        else if (name !== 'README.txt') throw unexpected(name);
      }
    }
    const kept = out.map(([name]) => name);
    return {
      files: kept,
      zip: await writeZip([['README.txt', Buffer.from(readme)], ...out], { store }),
    };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw refused(/** @type {Error} */ (err).message, recording);
  }
}
