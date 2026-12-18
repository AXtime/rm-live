// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { capturesRouter, newReceipt } from '../../src/api/captures.js';
import { toErrorResponse } from '../../src/app.js';
import { createRateLimiter } from '../../src/auth/rateLimit.js';
import { readZipEntry, zipEntries } from '../../src/backups/zip.js';
import { checkCapture } from '../../src/captures/check.js';
import { auditRepo } from '../../src/db/repos/audit.js';
import { captureBlocksRepo, capturesRepo } from '../../src/db/repos/captures.js';
import { mergeClubs } from '../../src/db/repos/clubMerge.js';
import { fileRemovalsRepo } from '../../src/db/repos/fileRemovals.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { diskStorage } from '../../src/storage/storage.js';
import { AXTCAP, axtrec, CAPTURE_ZIP, recordingZip } from '../helpers/captures.js';
import { apiClient } from '../helpers/client.js';
import { testDb } from '../helpers/db.js';
import { listen } from '../helpers/http.js';
import { addClub, setKey } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';
import { tempDir } from '../helpers/tmp.js';
import { makeZip } from '../helpers/zip.js';

// Timer captures (L33): an RM paired with a club sends a zip with the club's key; live checks
// it, keeps a copy it built again, and only site admins see it.

const PASSWORD = 'a long test password';
const ZIP = CAPTURE_ZIP;
const CAP = 'cap-20261216-0101-jacircuits-chrono';
/** Headers RM sends, without the key (each test adds its club's). */
const HEADERS = {
  'content-type': 'application/zip',
  'x-capture-consent': 'test-data',
  'x-capture-mode': 'guided',
  'x-capture-timer': encodeURIComponent('FarmTek Polaris / JAC Chrono'),
  'x-capture-club': encodeURIComponent('Test Région'),
  'x-capture-note': encodeURIComponent('Two cars on course\nthen a reset'),
  'x-rm-version': '3.0.0-alpha.5',
};

/**
 * POST raw bytes to /api/v1/captures.
 * @param {string} url
 * @param {Buffer} body
 * @param {Record<string, string>} headers
 * @param {string} [host]
 * @returns {Promise<{ status: number, body: any, headers: http.IncomingHttpHeaders }>}
 */
function send(url, body, headers, host = 'live.axti.test') {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: '/api/v1/captures',
        method: 'POST',
        headers: { host, 'content-length': String(body.length), ...headers },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          text += c;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            parsed = text;
          }
          resolve({ status: res.statusCode ?? 0, body: parsed, headers: res.headers });
        });
      },
    );
    // A refused upload may close the connection before the whole body is written.
    req.on('error', (err) => {
      if (
        /** @type {any} */ (err).code === 'EPIPE' ||
        /** @type {any} */ (err).code === 'ECONNRESET'
      )
        return;
      reject(err);
    });
    req.end(body);
  });
}

/**
 * GET a file as bytes, with the client's cookie.
 * @param {string} url
 * @param {string} p
 * @param {string | null} cookie
 * @returns {Promise<{ status: number, bytes: Buffer, headers: http.IncomingHttpHeaders }>}
 */
function getBytes(url, p, cookie) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    http
      .get(
        {
          hostname: base.hostname,
          port: base.port,
          path: `/api/v1${p}`,
          headers: { host: 'live.axti.test', ...(cookie ? { cookie } : {}) },
        },
        (res) => {
          /** @type {Buffer[]} */
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              bytes: Buffer.concat(chunks),
              headers: res.headers,
            }),
          );
        },
      )
      .on('error', reject);
  });
}

/** @param {{ url: string, sent: any[] }} server @param {string} email */
async function person({ url, sent }, email) {
  const api = apiClient(url);
  await api.post('/auth/signup', { name: email.split('@')[0], email, password: PASSWORD });
  const res = await api.post('/auth/verify', {
    token: tokenFromMail(sent, email, '/verify'),
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  return api;
}

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db } = server.running;
  const users = usersRepo(db);
  const boss = await person(server, 'boss@example.com');
  users.setSiteAdmin(/** @type {any} */ (users.getByEmail('boss@example.com')).id, true);
  const alex = await person(server, 'alex@example.com');
  const { club, key } = addClub(db, 'nwr');
  const GOOD = { ...HEADERS, authorization: `Bearer ${key}` };
  return { ...server, db, boss, alex, club, key, GOOD };
}

/** Every stored file under `<dataDir>/files/captures`. @param {string} dataDir */
function storedFiles(dataDir) {
  const dir = path.join(dataDir, 'files', 'captures');
  try {
    return readdirSync(dir).map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

test('a paired RM sends a capture and gets a receipt; live keeps its own copy, encrypted', async (t) => {
  const { url, db, dataDir, club, GOOD, boss } = await setup(t);
  const res = await send(url, ZIP, GOOD);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.match(res.body.receipt, /^CAP-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.match(res.body.receipt, /^[A-Za-z0-9_-]{1,64}$/); // what RM keeps
  assert.equal(res.body.size, ZIP.length);
  assert.ok(!Number.isNaN(Date.parse(res.body.receivedAt)));

  const row = capturesRepo(db).get(res.body.receipt);
  assert.ok(row);
  assert.equal(row.mode, 'guided');
  assert.equal(row.timer, 'FarmTek Polaris / JAC Chrono');
  assert.equal(row.clubId, club.id);
  assert.equal(row.clubName, club.name, 'the club the key belongs to, not the header');
  assert.equal(row.note, 'Two cars on course\nthen a reset');
  assert.equal(row.rmVersion, '3.0.0-alpha.5');
  assert.deepEqual(row.files, [`${CAP}.axtcap`, `${CAP}.truth.json`, `${CAP}.report.json`]);
  assert.equal(fileRemovalsRepo(db).count(false), 0, 'nothing left queued for removal');

  const files = storedFiles(dataDir);
  assert.equal(files.length, 1);
  const stored = readFileSync(/** @type {string} */ (files[0]));
  assert.equal(stored.indexOf(Buffer.from('jacircuits')), -1, 'not stored in the clear');

  // What a site admin downloads is the zip live built: its own README, RM's files rewritten.
  const file = await getBytes(url, `/admin/captures/${res.body.receipt}/file`, boss.cookie);
  assert.equal(file.status, 200);
  assert.notDeepEqual(file.bytes, ZIP);
  assert.deepEqual(
    zipEntries(file.bytes).map((e) => e.name),
    ['README.txt', ...row.files],
  );
  const readme = String(readZipEntry(file.bytes, 'README.txt'));
  assert.match(readme, /NWR Autocross \(nwr\)/);
  assert.match(readme, /Two cars on course\nthen a reset/);
  assert.equal(String(readZipEntry(file.bytes, `${CAP}.axtcap`)), AXTCAP);
  assert.equal(row.size, file.bytes.length);
});

test('only an RM paired with an active club may send, and not a club that was stopped', async (t) => {
  const { url, db, club, key } = await setup(t);
  const noKey = await send(url, ZIP, HEADERS);
  assert.equal(noKey.status, 401);
  assert.match(noKey.body.error.message, /club key/);
  const wrong = await send(url, ZIP, { ...HEADERS, authorization: 'Bearer not-a-real-key' });
  assert.equal(wrong.status, 401);
  const suspended = addClub(db, 'sus', 'suspended');
  assert.equal(
    (await send(url, ZIP, { ...HEADERS, authorization: `Bearer ${suspended.key}` })).status,
    403,
  );
  captureBlocksRepo(db).set(club.id, true, null);
  const blocked = await send(url, ZIP, { ...HEADERS, authorization: `Bearer ${key}` });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.error.message, /email/);
  captureBlocksRepo(db).set(club.id, false, null);
  assert.equal((await send(url, ZIP, { ...HEADERS, authorization: `Bearer ${key}` })).status, 201);
  // A replaced key stops working.
  setKey(db, club.id);
  assert.equal((await send(url, ZIP, { ...HEADERS, authorization: `Bearer ${key}` })).status, 401);
  assert.equal(capturesRepo(db).usage().count, 1);
});

test('only the headers RM must send are required, and the zip must hold a recording', async (t) => {
  const { url, GOOD } = await setup(t);
  const auth = { authorization: GOOD.authorization };
  const minimal = { ...auth, 'x-capture-consent': 'test-data', 'x-capture-mode': 'live' };
  assert.equal((await send(url, ZIP, minimal)).status, 201);

  const noConsent = await send(url, ZIP, { ...GOOD, 'x-capture-consent': '' });
  assert.equal(noConsent.status, 400);
  assert.ok(noConsent.body.error.fields['x-capture-consent']);
  const { 'x-capture-mode': _m, ...noMode } = GOOD;
  const badMode = await send(url, ZIP, noMode);
  assert.equal(badMode.status, 400);
  assert.ok(badMode.body.error.fields['x-capture-mode']);
  assert.equal((await send(url, ZIP, { ...GOOD, 'x-capture-club': '%E0%A4%A' })).status, 400);
  assert.equal((await send(url, ZIP, { ...GOOD, 'x-capture-timer': 'x'.repeat(101) })).status, 400);
  assert.equal(
    (await send(url, ZIP, { ...GOOD, 'x-capture-club': encodeURIComponent('a\u0007b') })).status,
    400,
  );

  const notZip = await send(url, Buffer.from('just some text, not a zip at all'), GOOD);
  assert.equal(notZip.status, 415);
  const noRecording = await send(url, makeZip({ 'README.txt': 'hi' }), GOOD);
  assert.equal(noRecording.status, 415);
  assert.match(noRecording.body.error.message, /axtcap/);
  const smuggled = await send(url, makeZip({ [`${CAP}.axtcap`]: AXTCAP, 'run.exe': 'MZ' }), GOOD);
  assert.equal(smuggled.status, 415);
  assert.match(smuggled.body.error.message, /run\.exe/);
  const badLine = makeZip({ [`${CAP}.axtcap`]: `${AXTCAP}<script>\n` });
  assert.equal((await send(url, badLine, GOOD)).status, 415);
});

test('a capture over 5 MB is refused with 413', async (t) => {
  const { url, db, GOOD } = await setup(t);
  const big = makeZip({ 'cap-1.axtcap': randomBytes(5 * 1024 * 1024 + 10) }, { store: true });
  const res = await send(url, big, GOOD);
  assert.equal(res.status, 413);
  assert.equal(capturesRepo(db).usage().count, 0);
});

test('an event-day recording is taken as a capture in recording mode', async (t) => {
  const { url, db, GOOD, boss } = await setup(t);
  const AS_RECORDING = { ...GOOD, 'x-capture-mode': 'recording' };
  const res = await send(url, recordingZip(), AS_RECORDING);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const row = /** @type {any} */ (capturesRepo(db).get(res.body.receipt));
  assert.equal(row.mode, 'recording');
  assert.deepEqual(row.files, ['event-12-2026-12-17.axtrec']);
  const file = await getBytes(url, `/admin/captures/${res.body.receipt}/file`, boss.cookie);
  const rec = /** @type {Buffer} */ (readZipEntry(file.bytes, 'event-12-2026-12-17.axtrec'));
  assert.deepEqual(
    zipEntries(rec).map((e) => e.name),
    ['manifest.json', 'start.db', 'inputs.jsonl', 'end.json'],
  );

  // Each mode needs its own kind of recording in the zip.
  const timerZipAsRecording = await send(url, ZIP, AS_RECORDING);
  assert.equal(timerZipAsRecording.status, 415);
  assert.match(timerZipAsRecording.body.error.message, /axtrec/);
  assert.equal((await send(url, recordingZip(), GOOD)).status, 415);

  // Only an anonymized recording is taken: its manifest must say so.
  const named = recordingZip(axtrec({ 'manifest.json': '{"format":1,"anonymized":false}' }));
  const notAnonymized = await send(url, named, AS_RECORDING);
  assert.equal(notAnonymized.status, 415);
  assert.match(notAnonymized.body.error.message, /anonymized/);
  const notDb = recordingZip(axtrec({ 'start.db': 'SQLite format 3' }));
  assert.equal((await send(url, notDb, AS_RECORDING)).status, 415);
  assert.equal((await send(url, recordingZip(Buffer.from('not a zip')), AS_RECORDING)).status, 415);
});

test('a recording may be up to 10 MB; timer captures stay at 5 MB', async (t) => {
  const { url, db, GOOD } = await setup(t);
  const AS_RECORDING = { ...GOOD, 'x-capture-mode': 'recording' };
  const sized = (/** @type {number} */ bytes) =>
    makeZip({ 'day.axtrec': randomBytes(bytes) }, { store: true });
  // Over the limit is refused before anything is unpacked.
  assert.equal((await send(url, sized(10 * 1024 * 1024 + 10), AS_RECORDING)).status, 413);
  // Under it, the size passes and the contents decide (random bytes are no recording).
  assert.equal((await send(url, sized(8 * 1024 * 1024), AS_RECORDING)).status, 415);
  const eightCapture = makeZip({ 'cap-1.axtcap': randomBytes(8 * 1024 * 1024) }, { store: true });
  assert.equal((await send(url, eightCapture, GOOD)).status, 413);
  assert.equal(capturesRepo(db).usage().count, 0);
});

test('captures are taken on live.axti.me only, not on a club address', async (t) => {
  const { url, GOOD } = await setup(t);
  assert.equal((await send(url, ZIP, GOOD, 'nwr.axti.test')).status, 404);
});

test('ten captures an hour per address, then 429 with Retry-After', async (t) => {
  const { url, GOOD } = await setup(t);
  for (let i = 0; i < 10; i++) assert.equal((await send(url, ZIP, GOOD)).status, 201);
  const res = await send(url, ZIP, GOOD);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers['retry-after']) > 0);
});

test('site admins list, download and delete captures; others cannot', async (t) => {
  const { url, db, dataDir, boss, alex, club, GOOD } = await setup(t);
  const { receipt } = (await send(url, ZIP, GOOD)).body;

  assert.equal((await apiClient(url).get('/admin/captures')).status, 401);
  assert.equal((await alex.get('/admin/captures')).status, 403);
  assert.equal((await getBytes(url, `/admin/captures/${receipt}/file`, null)).status, 401);
  assert.equal((await getBytes(url, `/admin/captures/${receipt}/file`, alex.cookie)).status, 403);
  assert.equal((await alex.del(`/admin/captures/${receipt}`)).status, 403);
  assert.equal((await boss.get('/admin/captures', {})).status, 200);
  // Not on a club address, even for a site admin.
  const onClub = apiClient(url, { host: 'nwr.axti.test' });
  onClub.cookie = boss.cookie;
  assert.notEqual((await onClub.get('/admin/captures')).status, 200);

  const listed = await boss.get('/admin/captures');
  assert.equal(listed.body.items.length, 1);
  const [item] = listed.body.items;
  assert.equal(item.receipt, receipt);
  assert.equal(item.timer, 'FarmTek Polaris / JAC Chrono');
  assert.deepEqual(item.club, { id: club.id, slug: 'nwr', name: club.name, blocked: false });
  assert.equal(item.downloadedAt, null);
  assert.deepEqual(listed.body.blocked, []);
  assert.equal(listed.body.usage.count, 1);
  assert.equal(listed.body.usage.bytes, item.size);

  const file = await getBytes(url, `/admin/captures/${receipt.toLowerCase()}/file`, boss.cookie);
  assert.equal(file.status, 200);
  assert.equal(file.bytes.length, item.size);
  // Always a download, never shown in the browser.
  assert.equal(file.headers['content-type'], 'application/zip');
  assert.match(
    String(file.headers['content-disposition']),
    new RegExp(`^attachment; filename="?${receipt}\\.zip`),
  );
  assert.equal(file.headers['x-content-type-options'], 'nosniff');
  assert.match(String(file.headers['content-security-policy']), /sandbox/);
  assert.ok((await boss.get('/admin/captures')).body.items[0].downloadedAt);
  assert.equal((await getBytes(url, '/admin/captures/nope/file', boss.cookie)).status, 400);
  assert.equal(
    (await getBytes(url, '/admin/captures/CAP-0000-0000/file', boss.cookie)).status,
    404,
  );

  assert.equal((await boss.del('/admin/captures/not-a-receipt')).status, 400);
  assert.equal((await boss.del(`/admin/captures/${receipt}`)).status, 204);
  assert.equal((await boss.del(`/admin/captures/${receipt}`)).status, 404);
  assert.equal(capturesRepo(db).get(receipt), null);
  assert.equal(storedFiles(dataDir).length, 0);
  assert.equal(fileRemovalsRepo(db).count(false), 0);
  const entry = auditRepo(db)
    .listAll({ limit: 5 })
    .find((e) => e.action === 'capture.deleted');
  assert.ok(entry);
  assert.equal(entry.detail.receipt, receipt);
});

test('site admins stop a club sending captures and let it again; others cannot', async (t) => {
  const { url, db, boss, alex, club, GOOD } = await setup(t);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  const block = { clubId: club.id, blocked: true };
  assert.equal((await apiClient(url).post('/admin/captures/blocks', block)).status, 401);
  assert.equal((await alex.post('/admin/captures/blocks', block)).status, 403);
  assert.equal((await boss.post('/admin/captures/blocks', { clubId: 'nwr' })).status, 400);
  assert.equal((await boss.post('/admin/captures/blocks', { ...block, extra: 1 })).status, 400);
  assert.equal((await boss.post('/admin/captures/blocks', { ...block, clubId: 9999 })).status, 404);

  const done = await boss.post('/admin/captures/blocks', block);
  assert.equal(done.status, 200);
  assert.deepEqual(
    done.body.blocked.map((/** @type {any} */ b) => b.slug),
    ['nwr'],
  );
  assert.equal((await send(url, ZIP, GOOD)).status, 403);
  const listed = await boss.get('/admin/captures');
  assert.equal(listed.body.items[0].club.blocked, true);
  assert.equal(listed.body.blocked[0].name, club.name);
  // Stopping it twice changes nothing and adds no second history entry.
  assert.equal((await boss.post('/admin/captures/blocks', block)).status, 200);

  const again = await boss.post('/admin/captures/blocks', { ...block, blocked: false });
  assert.deepEqual(again.body.blocked, []);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  const actions = auditRepo(db)
    .listAll({ limit: 10 })
    .map((e) => e.action)
    .filter((a) => a.startsWith('capture.club'));
  assert.deepEqual(actions.sort(), ['capture.club_blocked', 'capture.club_unblocked']);
});

test('a stopped club stays stopped when merged into a club without a key', async (t) => {
  const { url, db, club, key, GOOD } = await setup(t);
  const sent = (await send(url, ZIP, GOOD)).body.receipt;
  captureBlocksRepo(db).set(club.id, true, null);
  const kept = addClub(db, 'kept').club;
  db.prepare('DELETE FROM club_keys WHERE club_id = ?').run(kept.id);
  db.transaction(() => mergeClubs(db, club.id, kept.id));
  // The merged club's key moved to the club kept, and so did the stop and its captures.
  assert.equal(captureBlocksRepo(db).isBlocked(kept.id), true);
  assert.equal(capturesRepo(db).get(sent)?.clubId, kept.id);
  assert.equal((await send(url, ZIP, { ...HEADERS, authorization: `Bearer ${key}` })).status, 403);
});

/**
 * The upload router alone, with small limits, on a platform host.
 * @param {import('node:test').TestContext} t
 * @param {Partial<typeof import('../../src/api/captures.js').CAPTURE_LIMITS>} limits
 * @param {number} [readDeadlineMs]
 * @param {number} [maxReading]
 */
async function smallServer(t, limits, readDeadlineMs = 60_000, maxReading = 8) {
  let now = 1_750_000_000_000;
  const db = testDb(t, { clock: () => now });
  const storage = diskStorage(tempDir(t));
  const { key: clubKey } = addClub(db, 'nwr');
  const app = express();
  // Tests choose the sender's address with X-Forwarded-For.
  app.set('trust proxy', 'loopback');
  app.use((req, _res, next) => {
    /** @type {any} */ (req).tenant = { kind: 'platform' };
    next();
  });
  app.use(
    '/api/v1',
    capturesRouter({
      db,
      storage,
      key: randomBytes(32),
      addressLimit: createRateLimiter({ limit: 100, windowMs: 60 * 60 * 1000 }),
      clubLimit: createRateLimiter({
        limit: limits.perClubPerHour ?? 100,
        windowMs: 60 * 60 * 1000,
        clock: () => now,
      }),
      limits: {
        perAddressPerHour: 100,
        perClubPerHour: 100,
        perDay: 100,
        count: 100,
        bytes: 2 ** 40,
        ...limits,
      },
      readDeadlineMs,
      maxReading,
    }),
  );
  app.use(
    /**
     * @param {unknown} err
     * @param {import('express').Request} _req
     * @param {import('express').Response} res
     * @param {import('express').NextFunction} _next
     */
    (err, _req, res, _next) => {
      const { status, body } = toErrorResponse(err);
      res.status(status).json(body);
    },
  );
  const url = await listen(t, app);
  const GOOD = { ...HEADERS, authorization: `Bearer ${clubKey}` };
  return { url, db, GOOD, advance: (/** @type {number} */ ms) => (now += ms) };
}

test('past the daily total, sends get 429 until the day has passed', async (t) => {
  const { url, advance, GOOD } = await smallServer(t, { perDay: 2 });
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  const res = await send(url, ZIP, GOOD);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers['retry-after']) > 0);
  advance(24 * 60 * 60 * 1000 + 1);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
});

test('when the space for captures is full, sends get 503 until some are deleted', async (t) => {
  const { url, db, GOOD } = await smallServer(t, { count: 2 });
  const first = await send(url, ZIP, GOOD);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  const res = await send(url, ZIP, GOOD);
  assert.equal(res.status, 503);
  capturesRepo(db).remove(first.body.receipt);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
});

test('a send that stalls is cut off, and the next one from that address goes through', async (t) => {
  const { url, GOOD } = await smallServer(t, {}, 200);
  const base = new URL(url);
  const stalled = await new Promise((resolve) => {
    const req = http.request({
      hostname: base.hostname,
      port: base.port,
      path: '/api/v1/captures',
      method: 'POST',
      headers: { ...GOOD, 'content-length': String(ZIP.length) },
    });
    req.on('response', (res) => resolve(res.statusCode));
    req.on('error', () => resolve('closed'));
    req.write(ZIP.subarray(0, 10)); // and never the rest
  });
  assert.ok(stalled === 408 || stalled === 'closed', String(stalled));
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
});

test('the space limit counts the zip kept, not the 5 MB maximum', async (t) => {
  const kept = (await checkCapture(ZIP, 'guided', { readme: 'x' })).zip.length;
  // Live's README differs a little in length from 'x', so leave room for it.
  const { url, GOOD } = await smallServer(t, { bytes: kept * 2 + 1000 });
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  assert.equal((await send(url, ZIP, GOOD)).status, 201);
  assert.equal((await send(url, ZIP, GOOD)).status, 503);
});

test('ten captures an hour per club, from any address, then 429', async (t) => {
  const { url, GOOD } = await smallServer(t, { perClubPerHour: 2 });
  const from = (/** @type {string} */ ip) => ({ ...GOOD, 'x-forwarded-for': ip });
  assert.equal((await send(url, ZIP, from('192.0.2.1'))).status, 201);
  assert.equal((await send(url, ZIP, from('192.0.2.2'))).status, 201);
  const res = await send(url, ZIP, from('192.0.2.3'));
  assert.equal(res.status, 429);
  assert.match(res.body.error.message, /this club/);
  assert.ok(Number(res.headers['retry-after']) > 0);
});

test('past the bodies read at once, a send from another address is refused, not queued', async (t) => {
  const { url, GOOD } = await smallServer(t, {}, 60_000, 1);
  const base = new URL(url);
  const slow = http.request({
    hostname: base.hostname,
    port: base.port,
    path: '/api/v1/captures',
    method: 'POST',
    headers: { ...GOOD, 'content-length': String(ZIP.length), 'x-forwarded-for': '192.0.2.1' },
  });
  slow.on('error', () => {});
  slow.write(ZIP.subarray(0, 10));
  await new Promise((resolve) => setTimeout(resolve, 100));
  const res = await send(url, ZIP, { ...GOOD, 'x-forwarded-for': '192.0.2.2' });
  assert.equal(res.status, 503);
  assert.equal(res.headers['retry-after'], '60');
  slow.end(ZIP.subarray(10));
  await new Promise((resolve) => slow.on('response', resolve));
  assert.equal((await send(url, ZIP, { ...GOOD, 'x-forwarded-for': '192.0.2.2' })).status, 201);
});

test('receipts use the unambiguous alphabet', () => {
  for (let i = 0; i < 200; i++)
    assert.match(newReceipt(), /^CAP-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
});
