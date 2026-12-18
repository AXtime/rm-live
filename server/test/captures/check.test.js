// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { readZipEntry, zipEntries } from '../../src/backups/zip.js';
import {
  checkCapture,
  MAX_ENTRIES,
  readZipStrict,
  rewriteCapture,
  rewriteDatabase,
} from '../../src/captures/check.js';
import { AXTCAP, axtrec, CAPTURE_ZIP, recordingZip, startDb } from '../helpers/captures.js';
import { makeZip } from '../helpers/zip.js';

// What a timer capture may hold (L33, Chris 2026-12-18): read strictly, parsed through, and
// built again before live keeps it.

const ABOUT = { readme: 'Live’s own README' };
const CAP = 'cap-20261216-0101-jacircuits-chrono.axtcap';

/** @param {Buffer} zip @param {string} name */
const entry = (zip, name) => String(readZipEntry(zip, name));

/**
 * The zip with its first central directory entry changed.
 * @param {Buffer} zip
 * @param {(buf: Buffer, at: number) => void} change `at` is where the entry starts
 */
function patchCentral(zip, change) {
  const copy = Buffer.from(zip);
  const at = copy.readUInt32LE(copy.length - 22 + 16);
  change(copy, at);
  return copy;
}

/** @param {Promise<unknown>} p @param {RegExp} message */
const refused = (p, message) => assert.rejects(p, { status: 415, message });

test('a guided test is kept as a zip live built: its own README, the files rewritten', async () => {
  const { files, zip } = await checkCapture(CAPTURE_ZIP, 'guided', ABOUT);
  assert.deepEqual(files, [
    CAP,
    'cap-20261216-0101-jacircuits-chrono.truth.json',
    'cap-20261216-0101-jacircuits-chrono.report.json',
  ]);
  assert.deepEqual(
    zipEntries(zip).map((e) => e.name),
    ['README.txt', ...files],
  );
  assert.equal(entry(zip, 'README.txt'), 'Live’s own README');
  assert.equal(entry(zip, CAP), AXTCAP);
  assert.equal(
    entry(zip, 'cap-20261216-0101-jacircuits-chrono.truth.json'),
    '{\n  "runs": []\n}\n',
  );
  assert.notDeepEqual(zip, CAPTURE_ZIP);
});

test('a live view recording may have no timer type; an event day may hold several', async () => {
  const raw = `${JSON.stringify({ format: 2, device: null })}\n{"t":0,"b":"AAE="}\n`;
  assert.deepEqual(
    (await checkCapture(makeZip({ 'cap-1-raw.axtcap': raw }), 'live', ABOUT)).files,
    ['cap-1-raw.axtcap'],
  );
  const day = makeZip({
    'README.txt': 'An event day',
    'hw-20261217-080000-jacircuits-chrono.axtcap': AXTCAP,
    'hw-20261217-120000-jacircuits-chrono.axtcap': AXTCAP,
    'event-day.truth.json': '{"runs":[]}',
  });
  assert.equal((await checkCapture(day, 'event-day', ABOUT)).files.length, 3);
});

test('only the files a mode expects, with plain names', async () => {
  const guided = (/** @type {Record<string, string | Buffer>} */ files) =>
    checkCapture(makeZip(files), 'guided', ABOUT);
  await refused(guided({ 'README.txt': 'hi' }), /no \.axtcap/);
  await refused(guided({ [CAP]: AXTCAP, 'run.exe': 'MZ' }), /run\.exe is not a file RM sends/);
  await refused(guided({ [CAP]: AXTCAP, 'cap-2.axtcap': AXTCAP }), /one \.axtcap/);
  await refused(guided({ [CAP]: AXTCAP, 'other.truth.json': '{}' }), /other\.truth\.json/);
  await refused(guided({ 'a/cap-1.axtcap': AXTCAP }), /not a plain file name/);
  await refused(guided({ '../cap-1.axtcap': AXTCAP }), /not a plain file name/);
  await refused(guided({ '.cap-1.axtcap': AXTCAP }), /not a plain file name/);
  await refused(guided({ 'cap-1.axtcap\\x': AXTCAP }), /not a plain file name/);
  await refused(guided({ 'folder/': '' }), /not a plain file name/);
  await refused(
    checkCapture(makeZip({ 'cap-1.axtcap': AXTCAP }), 'recording', ABOUT),
    /one \.axtrec/,
  );
  await refused(
    checkCapture(makeZip({ 'day.axtrec': axtrec(), 'README.txt': 'x' }), 'recording', ABOUT),
    /README\.txt is not a file RM sends/,
  );
  const many = /** @type {Record<string, string>} */ ({});
  for (let i = 0; i < 21; i++) many[`hw-${i}.axtcap`] = AXTCAP;
  await refused(checkCapture(makeZip(many), 'event-day', ABOUT), /more than 20 recordings/);
  const tooMany = /** @type {Record<string, string>} */ ({ [CAP]: AXTCAP });
  for (let i = 0; i < MAX_ENTRIES; i++) tooMany[`f${i}.txt`] = '';
  await refused(guided(tooMany), /more than 24 files/);
});

test('every .axtcap line must be a read, a write or a marker', async () => {
  const header = JSON.stringify({ format: 2, device: 'jacircuits-chrono' });
  const cap = (/** @type {string[]} */ lines) => Buffer.from(`${[header, ...lines].join('\n')}\n`);
  assert.throws(() => rewriteCapture(cap(['{"t":0,"r":"QQ=="}']), 'x.axtcap'), /line 2/);
  assert.throws(() => rewriteCapture(cap(['not json']), 'x.axtcap'), /line 2: not JSON/);
  assert.throws(() => rewriteCapture(cap(['{"t":-1,"b":"QQ=="}']), 'x.axtcap'), /no time/);
  assert.throws(() => rewriteCapture(cap(['{"t":0,"b":"Q Q=="}']), 'x.axtcap'), /base64/);
  assert.throws(() => rewriteCapture(cap(['{"t":0,"m":{"kind":"<x>"}}']), 'x.axtcap'), /marker/);
  assert.throws(() => rewriteCapture(cap(['[1]']), 'x.axtcap'), /not an object/);
  assert.throws(() => rewriteCapture(Buffer.from('{"device":"../x"}\n'), 'x.axtcap'), /timer type/);
  assert.throws(() => rewriteCapture(Buffer.from([0xff, 0xfe, 0x0a]), 'x.axtcap'), /UTF-8/);
  assert.throws(() => rewriteCapture(Buffer.from(''), 'x.axtcap'), /empty/);
  assert.throws(
    () => rewriteCapture(Buffer.from('{"format":999,"device":"foo"}\n'), 'x.axtcap'),
    /format/,
  );
  assert.throws(
    () => rewriteCapture(Buffer.from('{"format":"2","device":"foo"}\n'), 'x.axtcap'),
    /format/,
  );
  // Format 1 may leave the field out.
  assert.equal(
    String(rewriteCapture(Buffer.from('{"device":"foo"}\n'), 'x.axtcap')),
    '{"device":"foo"}\n',
  );
  // Blank lines go, and so does a last line cut off mid-write (RM stopped while recording).
  assert.equal(
    String(
      rewriteCapture(Buffer.from(`${header}\n\n{"t":1,"b":"QQ=="}\n{"t":2,"b":"Q`), 'x.axtcap'),
    ),
    `${header}\n{"t":1,"b":"QQ=="}\n`,
  );
  assert.throws(
    () => rewriteCapture(cap(['{"t":2,"b":"Q', '{"t":3,"b":"QQ=="}']), 'x.axtcap'),
    /line 2/,
  );
  assert.throws(() => rewriteCapture(cap(['{"t":2,"b":"Q']), 'x.axtcap'), /line 2: not JSON/);
  const deep = `${'{"a":'.repeat(40)}1${'}'.repeat(40)}`;
  assert.throws(
    () => rewriteCapture(cap([`{"t":0,"m":{"kind":"note","x":${deep}}}`]), 'x.axtcap'),
    /marker/,
  );
  assert.throws(
    () =>
      rewriteCapture(cap([`{"t":0,"m":{"kind":"note","x":"${'a'.repeat(5000)}"}}`]), 'x.axtcap'),
    /marker/,
  );
  assert.throws(
    () => rewriteCapture(Buffer.from(`{"device":null,"x":${deep}}\n`), 'x.axtcap'),
    /deep/,
  );
  // Fields RM never writes are left out of the copy live keeps.
  const kept = String(rewriteCapture(cap(['{"t":5,"b":"QQ==","x":"payload"}']), 'x.axtcap'));
  assert.equal(kept, `${header}\n{"t":5,"b":"QQ=="}\n`);
});

test('JSON side files must be JSON objects or lists, not too deep; large ones stay compact', async () => {
  const stem = CAP.slice(0, -'.axtcap'.length);
  await refused(
    checkCapture(
      makeZip({ [CAP]: AXTCAP, [`${stem}.truth.json`]: `${'['.repeat(40)}${']'.repeat(40)}` }),
      'guided',
      ABOUT,
    ),
    /nests deeper/,
  );
  const big = JSON.stringify({ runs: Array.from({ length: 60_000 }, (_, i) => [i, [i]]) });
  const kept = await checkCapture(
    makeZip({ [CAP]: AXTCAP, [`${stem}.report.json`]: big }),
    'guided',
    ABOUT,
  );
  assert.equal(entry(kept.zip, `${stem}.report.json`), `${big}\n`);
  await refused(
    checkCapture(makeZip({ [CAP]: AXTCAP, [`${stem}.truth.json`]: 'nope' }), 'guided', ABOUT),
    /truth\.json is not valid JSON/,
  );
  await refused(
    checkCapture(makeZip({ [CAP]: AXTCAP, [`${stem}.report.json`]: '42' }), 'guided', ABOUT),
    /not a JSON object or list/,
  );
});

test('zip tricks are refused: damage, encryption, links, comments, zip64, bombs', async () => {
  const one = makeZip({ [CAP]: AXTCAP });
  /** @param {Buffer} zip */
  const read = (zip) => () => readZipStrict(zip, { maxEntries: 24, budget: { left: 1e8 } });
  /** @param {() => Promise<unknown>} fn @param {RegExp} message */
  const fails = (fn, message) => assert.rejects(fn(), { message });
  await fails(read(Buffer.from('not a zip at all, just some text')), /not a zip/);
  await fails(read(Buffer.concat([one, Buffer.from('comment')])), /comment/);
  await fails(read(patchCentral(one, (b, at) => b.writeUInt16LE(0x0001, at + 8))), /encrypted/);
  await fails(
    read(patchCentral(one, (b, at) => b.writeUInt32LE((0o120777 << 16) >>> 0, at + 38))),
    /link or a folder/,
  );
  await fails(read(patchCentral(one, (b, at) => b.writeUInt16LE(12, at + 10))), /compression/);
  await fails(
    read(patchCentral(one, (b, at) => b.writeUInt32LE(0xffffffff, at + 24))),
    /zip64|more than live takes/,
  );
  await fails(read(patchCentral(one, (b, at) => b.writeUInt32LE(1, at + 16))), /damaged/);
  // Says it is small but unpacks to more.
  await fails(read(patchCentral(one, (b, at) => b.writeUInt32LE(10, at + 24))), /damaged/);
  const twice = Buffer.from(makeZip({ 'a.axtcap': AXTCAP, 'b.axtcap': AXTCAP }));
  twice.write('a', twice.indexOf('b.axtcap', twice.readUInt32LE(twice.length - 6)), 'latin1');
  await fails(read(twice), /twice|local header/);

  // A zip bomb: a few kilobytes that would unpack to 50 MB.
  const bomb = makeZip({ [CAP]: Buffer.alloc(50 * 1024 * 1024, 0x41) });
  assert.ok(bomb.length < 200 * 1024);
  await refused(checkCapture(bomb, 'guided', ABOUT), /more than live takes/);
});

test('an event-day recording: anonymized, RM files only, a sound database, built again', async () => {
  const { files, zip } = await checkCapture(recordingZip(), 'recording', ABOUT);
  assert.deepEqual(files, ['event-12-2026-12-17.axtrec']);
  const rec = /** @type {Buffer} */ (readZipEntry(zip, 'event-12-2026-12-17.axtrec'));
  assert.deepEqual(
    zipEntries(rec).map((e) => e.name),
    ['manifest.json', 'start.db', 'inputs.jsonl', 'end.json'],
  );
  assert.equal(JSON.parse(entry(rec, 'manifest.json')).anonymized, true);
  assert.equal(String(readZipEntry(rec, 'start.db')?.subarray(0, 15)), 'SQLite format 3');

  const inRec = (/** @type {Record<string, string | Buffer>} */ c) =>
    checkCapture(recordingZip(axtrec(c)), 'recording', ABOUT);
  await refused(inRec({ 'manifest.json': '{"anonymized":false}' }), /not an anonymized/);
  const withNotes = makeZip({
    'manifest.json': '{"anonymized":true}',
    'start.db': startDb(),
    'notes.txt': 'x',
  });
  await refused(
    checkCapture(recordingZip(withNotes), 'recording', ABOUT),
    /notes\.txt, which RM never writes/,
  );
  await refused(inRec({ 'notes.txt': 'x' }), /more than 4 files/);
  await refused(inRec({ 'start.db': 'SQLite format 3' }), /not an SQLite database/);
  await refused(inRec({ 'inputs.jsonl': '{"n":1}\nnot json\n' }), /inputs\.jsonl line 2/);
  await refused(inRec({ 'end.json': '[' }), /end\.json is not valid JSON/);
  await refused(
    checkCapture(recordingZip(Buffer.from('not a zip')), 'recording', ABOUT),
    /not a zip/,
  );
  await refused(
    checkCapture(
      recordingZip(makeZip({ 'manifest.json': '{"anonymized":true}' })),
      'recording',
      ABOUT,
    ),
    /no manifest\.json or start\.db/,
  );
});

test('start.db must be a whole SQLite database with RM’s tables, and is copied anew', async () => {
  const good = startDb((db) => {
    db.exec("CREATE TABLE junk (x TEXT); INSERT INTO junk VALUES ('secret-left-behind');");
    db.exec('DELETE FROM junk;');
  });
  const copy = await rewriteDatabase(good);
  assert.equal(copy.indexOf('secret-left-behind'), -1, 'no leftover bytes in free pages');

  await assert.rejects(rewriteDatabase(randomBytes(4096)), /not an SQLite database/);
  const damaged = Buffer.from(good);
  damaged.fill(0x55, 100, damaged.length);
  await assert.rejects(rewriteDatabase(damaged), /damaged/);
  const cut = good.subarray(0, good.length - 100);
  await assert.rejects(rewriteDatabase(cut), /damaged/);
  const wal = Buffer.from(good);
  wal[18] = 2;
  wal[19] = 2;
  await assert.rejects(rewriteDatabase(wal), /not a finished copy/);
  const other = startDb((db) => db.exec('DROP TABLE events'));
  await assert.rejects(rewriteDatabase(other), /not an RM database/);
});
