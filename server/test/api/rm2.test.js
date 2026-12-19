// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { deflateSync, gzipSync } from 'node:zlib';
import { newLegacyKey } from '../../src/clubs/keys.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { eventsRepo } from '../../src/db/repos/events.js';
import { reportsRepo } from '../../src/db/repos/reports.js';
import { statsOf } from '../../src/ingest/rm2.js';
import { apiClient } from '../helpers/client.js';
import { addClub, rm } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// RM 2.3's calls (L4, D-02): live results through /api/olr, the version check and the upgrade
// list. Payloads follow what RM 2.3's lib/olr.js sends (feature-parity "OLR payloads"); every
// name and value here is made up.

/**
 * A raw request, as RM 2.3 makes it.
 * @param {string} url
 * @param {string} method
 * @param {string} path
 * @param {{ host?: string, body?: string | Buffer, type?: string }} [options]
 * @returns {Promise<{ status: number, body: any }>}
 */
function raw(url, method, path, { host = 'live.axti.test', body, type } = {}) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path,
        method,
        headers: {
          host,
          ...(body !== undefined
            ? {
                'content-type': type ?? 'application/x-www-form-urlencoded',
                'content-length': Buffer.byteLength(body),
              }
            : {}),
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => {
          text += c;
        });
        res.on('end', () => {
          let parsed = text;
          try {
            parsed = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** Mongo-style ids, as RM 2.3 has them. */
const oid = (/** @type {number} */ n) => n.toString(16).padStart(24, '0');
const EID = oid(0xe1);

/** @param {number} n @param {string} first @param {Record<string, unknown>} [extra] */
const participant = (n, first, extra = {}) => ({
  _id: oid(n),
  id: oid(n),
  eventId: EID,
  memberId: oid(900 + n),
  driver: {
    name: `${first} Example`,
    firstName: first,
    lastName: 'Example',
    carNumber: String(10 + n),
    car: { description: 'Red Miata', make: 'Mazda', model: 'Miata', year: 1999, color: 'Red' },
    currentEmail: `${first.toLowerCase()}@example.com`,
    clubMemberId: 'M-1',
  },
  axClass: { name: 'SS', paxClass: '', index: 0.833, isLadies: false, category: 'Street' },
  runGroup: { name: 'Heat 1', color: 'red', label: 'H1' },
  paid: true,
  bestTime: 0,
  bestPaxTime: 0,
  rankOverall: 0,
  ...extra,
});

/** @param {number} n @param {number} p @param {number} seconds @param {Record<string, unknown>} [extra] */
const run = (n, p, seconds, extra = {}) => ({
  _id: oid(n),
  id: oid(n),
  participantId: oid(p),
  runNumber: n - 100,
  driverRunNumber: 1,
  session: 1,
  status: 'F',
  rawTime: seconds,
  totalTime: seconds,
  paxTime: Math.floor(seconds * 0.833 * 1000) / 1000,
  cones: 0,
  isDnf: false,
  getsRerun: false,
  isOff: false,
  finishTimestamp: '2027-04-11T17:00:00.000Z',
  coneHits: [],
  ...extra,
});

const FULL = {
  id: EID,
  location: 'Packwood',
  dateInt: 20270411,
  eventNumber: 3,
  season: 2027,
  participants: [
    participant(1, 'Ann', { bestTime: 45.123, bestPaxTime: 37.587, rankOverall: 1, totalRuns: 1 }),
    participant(2, 'Bo', { axClass: { name: 'SS', index: 0.833, isLadies: true } }),
  ],
  runs: [run(101, 1, 45.123)],
  queue: [{ id: oid(102), participantId: oid(2), runNumber: 2, driverRunNumber: 1 }],
};

/**
 * A form body as RM 2.3 sends it: `data` is deflated JSON in base64.
 * @param {string} type
 * @param {unknown} data
 * @param {string} [eid]
 */
const form = (type, data, eid = EID) =>
  new URLSearchParams({
    eid,
    type,
    data: deflateSync(JSON.stringify(data)).toString('base64'),
  }).toString();

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const a = addClub(db, 'nwr');
  const legacy = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: a.club.id,
    kind: 'rm2-legacy',
    keyHash: legacy.hash,
    prefix: legacy.prefix,
    createdBy: null,
  });
  server.running.app.locals.directory.refresh();
  /** @param {string} type @param {unknown} data @param {string} [eid] */
  const olr = (type, data, eid) =>
    raw(server.url, 'POST', `/api/olr?cloudkey=${legacy.key}`, { body: form(type, data, eid) });
  const club = apiClient(server.url, { host: 'nwr.axti.test' });
  const snapshot = async () => {
    const list = await club.get('/events');
    return (await club.get(`/events/${list.body.events[0].pathId}`)).body;
  };
  /** Post a report as RM 2.3 does: multipart form fields. @param {Record<string, string>} fields @param {string} [key] */
  const postReport = async (fields, key = legacy.key) => {
    const fd = new FormData();
    for (const [k, value] of Object.entries(fields)) fd.append(k, value);
    const encoded = new Response(fd);
    const body = Buffer.from(await encoded.arrayBuffer());
    return raw(server.url, 'POST', `/api/results?cloudkey=${key}`, {
      body,
      type: String(encoded.headers.get('content-type')),
    });
  };
  return { ...server, db, a, legacyKey: legacy.key, olr, club, snapshot, postReport };
}

test('a whole event from RM 2.3 shows like RM 3’s, with results fields only', async (t) => {
  const { olr, snapshot } = await setup(t);
  assert.deepEqual((await olr('full', FULL)).body, { success: true });
  const e = await snapshot();
  assert.equal(e.event.date, '2027-04-11');
  assert.equal(e.event.locationName, 'Packwood');
  assert.equal(e.event.seasonName, '2027');
  assert.equal(e.event.eventNumber, 3);
  assert.deepEqual(e.event.runGroups, [{ id: 1, name: 'Heat 1', color: 'red', label: 'H1' }]);

  const ann = e.participants.find((/** @type {any} */ p) => p.firstName === 'Ann');
  assert.equal(ann.bestMs, 45123);
  assert.equal(ann.bestPaxMs, 37587);
  assert.equal(ann.paxIndexE4, 8330);
  assert.equal(ann.carMake, 'Mazda');
  assert.equal(ann.runGroupId, 1);
  const text = JSON.stringify(e);
  for (const secret of ['example.com', 'M-1', oid(901), 'paid', 'memberId']) {
    assert.equal(text.includes(secret), false, `${secret} is not kept`);
  }

  const finished = e.runs.find((/** @type {any} */ r) => r.status === 'F');
  assert.equal(finished.participantId, ann.id);
  assert.equal(finished.totalMs, 45123);
  assert.equal(finished.finishedAt, Date.parse('2027-04-11T17:00:00.000Z'));
  const queued = e.runs.find((/** @type {any} */ r) => r.status === 'Q');
  assert.equal(queued.runNumber, 2);
  assert.equal(e.stats.ttod.participantId, ann.id);
  assert.equal(e.stats.ttod.ms, 45123);

  // Sent again whole, the same rows keep the same ids.
  await olr('full', FULL);
  const again = await snapshot();
  assert.equal(again.participants.find((/** @type {any} */ p) => p.firstName === 'Ann').id, ann.id);
  assert.equal(again.seq, e.seq + 1);
});

test('runs, the queue and registrations change the event one by one', async (t) => {
  const { olr, snapshot } = await setup(t);
  await olr('full', FULL);
  const before = await snapshot();
  const bo = before.participants.find((/** @type {any} */ p) => p.firstName === 'Bo');

  // Bo's queued run finishes, with two cones; Ann's places change.
  const newrun = {
    r: run(102, 2, 44.5, { cones: 2, totalTime: 48.5, coneHits: [{ station: 4, cones: 2 }] }),
    p: { id: oid(2), bestTime: 48.5, rankOverall: 2, totalRuns: 1, totalCones: 2 },
    c: [{ id: oid(1), driverName: 'Ann Example', rankOverall: 1, diffPrevOverall: 0 }],
  };
  assert.deepEqual((await olr('newrun', newrun)).body, { success: true });
  let e = await snapshot();
  assert.equal(e.seq, before.seq + 1);
  const r102 = e.runs.find((/** @type {any} */ r) => r.participantId === bo.id);
  assert.equal(r102.status, 'F', 'the queued run is now finished');
  assert.equal(r102.totalMs, 48500);
  assert.deepEqual(r102.coneHits, [{ station: 4, cones: 2 }]);
  assert.equal(e.participants.find((/** @type {any} */ p) => p.id === bo.id).bestMs, 48500);
  assert.equal(e.stats.coneKiller.participantId, bo.id);
  assert.equal(e.stats.womens.participantId, bo.id);

  // Queue: replaced whole, then one added, then one taken off.
  await olr('initq', { q: [{ id: oid(103), participantId: oid(1), runNumber: 3 }] });
  await olr('addq', { q: { id: oid(104), participantId: oid(2), runNumber: 4 } });
  await olr('delq', { q: oid(103) });
  e = await snapshot();
  assert.deepEqual(
    e.runs
      .filter((/** @type {any} */ r) => r.status === 'Q')
      .map((/** @type {any} */ r) => r.runNumber),
    [4],
  );
  // delq never removes a finished run.
  await olr('delq', { q: oid(102) });
  assert.equal(
    (await snapshot()).runs.filter((/** @type {any} */ r) => r.status === 'F').length,
    2,
  );

  // A run deleted in RM goes.
  await olr('delrun', {
    r: { id: oid(102) },
    p: { id: oid(2), bestTime: 0, rankOverall: 0 },
    c: [],
  });
  e = await snapshot();
  assert.equal(
    e.runs.some((/** @type {any} */ r) => r.participantId === bo.id && r.status === 'F'),
    false,
  );

  // A new registration, in a new run group.
  const cy = participant(3, 'Cy', { runGroup: { name: 'Heat 2', color: 'blue', label: 'H2' } });
  assert.deepEqual((await olr('reg', cy)).body, { success: true });
  e = await snapshot();
  const added = e.participants.find((/** @type {any} */ p) => p.firstName === 'Cy');
  assert.equal(added.runGroupId, 2);
  assert.equal(e.event.runGroups.length, 2);
});

test('a change for an event the server lacks asks RM 2.3 for the whole event', async (t) => {
  const { olr } = await setup(t);
  const res = await olr('addq', { q: { id: oid(5), participantId: oid(1), runNumber: 1 } });
  assert.deepEqual(res.body, { success: false, action: 'full' });
  // Unreadable changes too, so RM 2.3 can get unstuck.
  await olr('full', FULL);
  assert.deepEqual((await olr('newrun', { r: { nope: 1 } })).body, {
    success: false,
    action: 'full',
  });
  // An unreadable whole event can only be refused.
  const bad = await olr('full', { ...FULL, dateInt: 'soon' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.success, false);
});

test('only an active club’s RM 2.3 key works, on the platform, for its own club', async (t) => {
  const { url, db, a, olr, legacyKey } = await setup(t);
  const body = form('full', FULL);
  const post = (/** @type {string} */ path, host = 'live.axti.test') =>
    raw(url, 'POST', path, { body, host });
  assert.equal((await post('/api/olr')).status, 401);
  assert.equal((await post('/api/olr?cloudkey=not-a-key')).status, 401);
  assert.equal((await post(`/api/olr?cloudkey=${a.key}`)).status, 401, 'RM 3 keys don’t work');
  assert.equal((await post(`/api/olr?cloudkey=${legacyKey}`, 'nwr.axti.test')).status, 404);
  assert.equal((await post(`/api/olr?cloudkey=${legacyKey}`)).status, 200);
  const notForm = await raw(url, 'POST', `/api/olr?cloudkey=${legacyKey}`, {
    body: 'x',
    type: 'text/plain',
  });
  assert.equal(notForm.status, 415);
  assert.equal((await olr('rename', {})).status, 400);
  assert.equal((await olr('full', FULL, '../etc')).status, 400);

  // Another club's RM 2.3 key with the same RM event id makes that club's own event.
  const b = addClub(db, 'oreg');
  const otherKey = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: b.club.id,
    kind: 'rm2-legacy',
    keyHash: otherKey.hash,
    prefix: otherKey.prefix,
    createdBy: null,
  });
  const other = await raw(url, 'POST', `/api/olr?cloudkey=${otherKey.key}`, {
    body: form('reg', participant(9, 'Zed')),
  });
  assert.deepEqual(other.body, { success: false, action: 'full' }, 'nwr’s event isn’t visible');

  clubsRepo(db).setStatus(a.club.id, 'suspended');
  assert.equal((await olr('full', FULL)).status, 403);
});

test('the version check never asks for an upgrade, and the upgrade list is empty', async (t) => {
  const { url, db, a, legacyKey } = await setup(t);
  const check = (/** @type {Record<string, string>} */ fields) =>
    raw(url, 'POST', '/api/version/latest', { body: new URLSearchParams(fields).toString() });
  const res = await check({ cloudKey: legacyKey, v: '2.3.5', os: 'win32', cn: 'PC', n: 'NWR' });
  assert.deepEqual(res.body, { major: '2', minor: '3', build: '5', current: '2.3.5' });
  assert.equal(
    db.prepare('SELECT rm_version FROM clubs WHERE id = ?').get(a.club.id)?.rm_version,
    '2.3.5',
  );
  assert.deepEqual((await check({ v: 'new' })).body.current, '2.3.7');

  const upgrade = await raw(
    url,
    'GET',
    `/api/upgrade?cloudkey=${legacyKey}&os=win32&bits=x64&cv=2.3.5`,
  );
  assert.deepEqual(upgrade.body, { success: true, builds: [] });
  assert.equal((await raw(url, 'GET', '/api/upgrade?os=win32')).status, 401);
});

const REPORT = {
  htmlData: '<html><body><h1>Results</h1><p>Ann Example 45.123</p></body></html>',
  cloudKey: 'ignored',
  season: '2027',
  eventNumber: '3',
  eventName: 'Points 3',
  eventDateInt: '20270411',
  eventId: EID,
};

/**
 * Save a report as one posted before L37 (or imported from the old site) was saved.
 * @param {any} running @param {number} clubId @param {string} id @param {string} html
 */
async function oldReport(running, clubId, id, html = '<html>old</html>') {
  const storageKey = `reports/${clubId}/${id}.html.gz`;
  await running.app.locals.storage.put(storageKey, gzipSync(html));
  return reportsRepo(running.db).save({
    id,
    clubId,
    rmEventId: EID,
    name: 'Points 3',
    season: '2027',
    eventNumber: 3,
    eventDate: '2027-04-11',
    storageKey,
    size: html.length,
  });
}

test('Post Results stores no HTML and answers with the event’s live page (L37)', async (t) => {
  const { db, a, olr, snapshot, postReport, legacyKey } = await setup(t);
  const reportFiles = () => db.prepare('SELECT COUNT(*) AS n FROM reports').get()?.n;

  // Not sent as live results yet: RM 2.3 shows the message, which says how to send it.
  const before = await postReport(REPORT);
  assert.equal(before.status, 410);
  assert.equal(before.body.success, false);
  assert.match(before.body.message, /no longer takes posted results pages/);
  assert.match(before.body.message, /Online Live Results/);

  assert.deepEqual((await olr('full', FULL)).body, { success: true });
  const { event } = await snapshot();
  const posted = await postReport(REPORT);
  assert.equal(posted.status, 200);
  assert.equal(posted.body.success, true);
  const m = /^http:\/\/nwr\.axti\.test(?::\d+)?\/e\/([^/?#]+)$/.exec(posted.body.url);
  assert.ok(m, posted.body.url);
  assert.equal(m[1], event.pathId, 'the link is the event’s live page');
  assert.equal(reportFiles(), 0, 'no HTML is kept');

  // A hidden event has no public page to link to.
  const row = eventsRepo(db).get(a.club.id, EID);
  assert.ok(row);
  eventsRepo(db).setHidden(row.id, true);
  const hidden = await postReport(REPORT);
  assert.equal(hidden.status, 409);
  assert.match(hidden.body.message, /hidden/);
  eventsRepo(db).setHidden(row.id, false);

  // An event brought in from the old site isn't public until the club shows its old results.
  db.prepare('UPDATE events SET imported = 1 WHERE id = ?').run(row.id);
  const imported = await postReport(REPORT);
  assert.equal(imported.status, 409);
  assert.match(imported.body.message, /old live\.axti\.me/);
  db.prepare('UPDATE clubs SET old_results_shown = 1 WHERE id = ?').run(a.club.id);
  assert.equal((await postReport(REPORT)).status, 200);

  // Only the club's own event: another club with the same RM 2.3 event id gets no link.
  const b = addClub(db, 'oreg');
  const otherKey = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: b.club.id,
    kind: 'rm2-legacy',
    keyHash: otherKey.hash,
    prefix: otherKey.prefix,
    createdBy: null,
  });
  assert.equal((await postReport(REPORT, otherKey.key)).status, 410);

  assert.equal((await postReport({ ...REPORT, eventId: '../x' })).status, 400);
  assert.equal((await postReport(REPORT, 'wrong-key-wrong-key')).status, 401);
  assert.equal((await postReport(REPORT, legacyKey)).status, 200);
  assert.equal(reportFiles(), 0);
});

test('reports posted before can still be deleted, only by their own club', async (t) => {
  const { db, url, a, legacyKey, running } = await setup(t);
  const report = await oldReport(running, a.club.id, 'abcdefgh1');
  const b = addClub(db, 'oreg');
  const otherKey = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: b.club.id,
    kind: 'rm2-legacy',
    keyHash: otherKey.hash,
    prefix: otherKey.prefix,
    createdBy: null,
  });
  const del = (/** @type {string} */ key, rid = report.id) =>
    raw(url, 'DELETE', `/api/result/${rid}?cloudkey=${key}`);
  assert.equal((await del(otherKey.key)).status, 404);
  assert.equal((await del('nope-nope-nope')).status, 401);
  assert.equal((await del(legacyKey, '../x')).status, 404);
  assert.deepEqual((await del(legacyKey)).body, { success: true, message: '' });
  assert.equal(await running.app.locals.storage.get(report.storageKey), null);
  assert.equal((await del(legacyKey)).status, 404);
});

test('a report is kept when its file can’t be removed', async (t) => {
  const { db, a, legacyKey, url, running } = await setup(t);
  const { id } = await oldReport(running, a.club.id, 'abcdefgh2');
  const storage = running.app.locals.storage;
  const remove = storage.remove;
  storage.remove = async () => {
    throw new Error('storage is down');
  };
  t.after(() => {
    storage.remove = remove;
  });
  assert.equal((await raw(url, 'DELETE', `/api/result/${id}?cloudkey=${legacyKey}`)).status, 500);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reports').get()?.n, 1, 'retry can find it');
  storage.remove = remove;
  assert.equal((await raw(url, 'DELETE', `/api/result/${id}?cloudkey=${legacyKey}`)).status, 200);
});

test('a report whose file changed while it was being deleted is kept', async (t) => {
  const { db, a, legacyKey, url, running } = await setup(t);
  const { id } = await oldReport(running, a.club.id, 'abcdefgh3');
  const storage = running.app.locals.storage;
  const remove = storage.remove;
  storage.remove = async (/** @type {string} */ key) => {
    storage.remove = remove;
    await remove(key);
    // An old-site import of the same report points the row at a new file meanwhile.
    await storage.put(`reports/${a.club.id}/newer.html.gz`, gzipSync('<html>newer</html>'));
    db.prepare('UPDATE reports SET storage_key = ? WHERE id = ?').run(
      `reports/${a.club.id}/newer.html.gz`,
      id,
    );
  };
  t.after(() => {
    storage.remove = remove;
  });
  assert.equal((await raw(url, 'DELETE', `/api/result/${id}?cloudkey=${legacyKey}`)).status, 409);
  const row = db.prepare('SELECT storage_key FROM reports WHERE id = ?').get(id);
  assert.ok(row, 'the newer report is still there');
  assert.ok(await storage.get(String(row.storage_key)), 'with its file');
});

test('an RM 2.3 key never works for RM 3’s calls', async (t) => {
  const { url, legacyKey } = await setup(t);
  assert.equal((await rm(url, legacyKey).hello()).status, 401);
});

test('unreadable changes ask for the whole event; a whole send replaces the run groups', async (t) => {
  const { url, legacyKey, olr, snapshot } = await setup(t);
  await olr('full', FULL);
  const corrupt = (/** @type {string} */ type) =>
    raw(url, 'POST', `/api/olr?cloudkey=${legacyKey}`, {
      body: new URLSearchParams({ eid: EID, type, data: 'bm90IGRlZmxhdGVk' }).toString(),
    });
  assert.deepEqual((await corrupt('addq')).body, { success: false, action: 'full' });
  assert.equal((await corrupt('full')).status, 400);
  // Passes the payload check but can't be a results row (a time past any real one).
  assert.deepEqual((await olr('reg', participant(5, 'Huge', { bestTime: 1e20 }))).body, {
    success: false,
    action: 'full',
  });
  assert.deepEqual((await olr('reg', participant(6, 'Nully', { isRookie: null }))).body, {
    success: true,
  });

  const regrouped = {
    ...FULL,
    participants: FULL.participants.map((p) => ({
      ...p,
      runGroup: { name: 'Heat A', color: 'green', label: 'A' },
    })),
  };
  await olr('full', regrouped);
  assert.deepEqual((await snapshot()).event.runGroups, [
    { id: 1, name: 'Heat A', color: 'green', label: 'A' },
  ]);
});

test('stats follow RM 3’s rules: FUN counts for men and women, count ties go by place', () => {
  const p = (/** @type {Record<string, any> & { id: number }} */ x) => ({
    bestMs: 0,
    bestPaxMs: 0,
    rankOverall: 0,
    rankPax: 0,
    isLadies: false,
    isFun: false,
    totalCones: 0,
    totalDnfs: 0,
    totalReruns: 0,
    ...x,
  });
  const stats = statsOf([
    p({ id: 1, bestMs: 46000, rankOverall: 2, rankPax: 1, bestPaxMs: 38000, totalCones: 3 }),
    p({ id: 2, bestMs: 45000, rankOverall: 1, isFun: true, totalCones: 3 }),
    p({ id: 3, bestMs: 47000, rankOverall: 3, isLadies: true, isFun: true }),
  ]);
  assert.equal(stats.ttod.participantId, 2);
  assert.equal(stats.mens.participantId, 2, 'a FUN driver can be top man');
  assert.equal(stats.womens.participantId, 3);
  assert.equal(stats.fun.participantId, 2);
  assert.deepEqual(stats.pax, { participantId: 1, ms: 38000 });
  assert.deepEqual(stats.coneKiller, { participantId: 2, count: 3 }, 'the tie goes to 1st overall');
});
