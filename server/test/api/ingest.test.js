// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { newClubKey } from '../../src/clubs/keys.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { eventRowsRepo, eventsRepo } from '../../src/db/repos/events.js';
import { apiClient } from '../helpers/client.js';
import { startTestServer } from '../helpers/server.js';

// The RM 3 → RM Live sync rules (conversion/sync-protocol.md), driven the way RM drives them.

/**
 * Add an active club with a key, straight in the database.
 * @param {import('../../src/db/sqlite.js').Db} db
 * @param {string} slug
 */
function addClub(db, slug, status = /** @type {'active' | 'suspended'} */ ('active')) {
  const club = clubsRepo(db).insert({
    slug,
    name: `${slug.toUpperCase()} Autocross`,
    shortName: slug.toUpperCase(),
    website: '',
    nationalBody: 'SCCA',
    timeZone: 'America/Los_Angeles',
    status,
    nameKey: slug,
    shortNameKey: slug,
    websiteHost: '',
    createdBy: null,
  });
  return { club, key: setKey(db, club.id) };
}

/**
 * Give the club a new key (replacing the old one) and return it.
 * @param {import('../../src/db/sqlite.js').Db} db
 * @param {number} clubId
 */
function setKey(db, clubId) {
  const { key, hash, prefix } = newClubKey();
  clubKeysRepo(db).replace({ clubId, kind: 'rm3', keyHash: hash, prefix, createdBy: null });
  return key;
}

const EVENT = {
  name: 'Season Opener',
  date: '2027-04-11',
  seasonName: '2027',
  eventNumber: 1,
  locationName: 'Packwood',
  conePenaltyMs: 2000,
  maxRunsPerDriver: 4,
  sessions: 1,
  currentSession: 1,
  runGroups: [{ id: 1, name: 'Heat 1', color: '#c00', label: 'H1' }],
};

/** @param {string} first @param {number} bestMs */
const driver = (first, bestMs) => ({
  firstName: first,
  lastName: 'Driver',
  carNumber: '42',
  className: 'SS',
  paxClass: 'SS',
  paxIndexE4: 8330,
  bestMs,
});

/**
 * A client that speaks for RM with a club key.
 * @param {string} url
 * @param {string} key
 */
function rm(url, key, epoch = randomUUID()) {
  const api = apiClient(url);
  const auth = { authorization: `Bearer ${key}` };
  return {
    epoch,
    hello: () => api.get('/hello', auth),
    /** @param {unknown[]} events @param {Record<string, unknown>} [extra] */
    send: (events, extra = {}) =>
      api.post('/ingest', { protocol: 1, rmVersion: '3.0.0', epoch, events, ...extra }, auth),
    /** A whole event, every change carrying `id`. */
    full(/** @type {string} */ liveId, /** @type {number} */ id, rows = /** @type {any[]} */ ([])) {
      return this.send([
        {
          liveId,
          full: true,
          changes: [
            { id, kind: 'event', rowId: 0, deleted: false, data: EVENT },
            ...rows.map((r) => ({ id, deleted: false, ...r })),
          ],
        },
      ]);
    },
    /** @param {string} liveId @param {any[]} changes */
    delta(liveId, changes) {
      return this.send([{ liveId, full: false, changes }]);
    },
  };
}

/**
 * The event's live rows, by `kind:rowId`.
 * @param {import('../../src/db/sqlite.js').Db} db
 * @param {number} clubId
 * @param {string} liveId
 */
function rowsOf(db, clubId, liveId) {
  const event = eventsRepo(db).get(clubId, liveId);
  if (!event) return null;
  return Object.fromEntries(
    eventRowsRepo(db)
      .list(event.id)
      .map((r) => [`${r.kind}:${r.rowId}`, r.data]),
  );
}

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const a = addClub(db, 'nwr');
  return { ...server, db, a };
}

test('GET /hello names the key’s club; bad, missing and replaced keys get 401', async (t) => {
  const { url, db, a } = await setup(t);
  const hello = await rm(url, a.key).hello();
  assert.equal(hello.status, 200);
  assert.deepEqual(hello.body, {
    protocol: 1,
    club: { name: 'NWR Autocross', slug: 'nwr', url: 'http://nwr.axti.test/' },
  });
  assert.equal((await apiClient(url).get('/hello')).status, 401);
  assert.equal((await rm(url, `rml_${'x'.repeat(43)}`).hello()).status, 401);
  const newer = setKey(db, a.club.id);
  assert.equal((await rm(url, a.key).hello()).status, 401);
  assert.equal((await rm(url, newer).hello()).status, 200);
  // Only on the platform host.
  const onClub = await apiClient(url, { host: 'nwr.axti.test' }).get('/hello', {
    authorization: `Bearer ${newer}`,
  });
  assert.equal(onClub.status, 404);
});

test('a suspended club’s key is refused with 403', async (t) => {
  const { url, db } = await setup(t);
  const s = addClub(db, 'gone', 'suspended');
  assert.equal((await rm(url, s.key).hello()).status, 403);
  assert.equal((await rm(url, s.key).full(randomUUID(), 1)).status, 403);
});

test('a whole event is stored with an address; a later whole send removes missing rows', async (t) => {
  const { url, db, a } = await setup(t);
  const client = rm(url, a.key);
  const liveId = randomUUID();
  const first = await client.full(liveId, 10, [
    { kind: 'participant', rowId: 1, data: driver('Ann', 45000) },
    { kind: 'participant', rowId: 2, data: driver('Bo', 46000) },
    { kind: 'stats', rowId: 0, data: { ttod: { participantId: 1, ms: 45000 } } },
  ]);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, {
    ok: true,
    events: [{ liveId, url: 'http://nwr.axti.test/e/2027-04-11-season-opener', resync: false }],
  });
  assert.deepEqual(Object.keys(rowsOf(db, a.club.id, liveId) ?? {}), [
    'participant:1',
    'participant:2',
    'stats:0',
  ]);
  const event = eventsRepo(db).get(a.club.id, liveId);
  assert.equal(event?.name, 'Season Opener');

  await client.full(liveId, 20, [{ kind: 'participant', rowId: 2, data: driver('Bo', 44000) }]);
  const rows = rowsOf(db, a.club.id, liveId) ?? {};
  assert.deepEqual(Object.keys(rows), ['participant:2']);
  assert.equal(rows['participant:2']?.bestMs, 44000);

  // A second event with the same name and date gets its own address.
  const other = await client.full(randomUUID(), 21);
  assert.equal(other.body.events[0].url, 'http://nwr.axti.test/e/2027-04-11-season-opener-2');
  // RM's version is noted (Q-07), and the key's last use.
  const seen = db.prepare('SELECT rm_version FROM clubs WHERE id = ?').get(a.club.id);
  assert.equal(seen?.rm_version, '3.0.0');
  assert.ok(clubKeysRepo(db).current(a.club.id, 'rm3')?.lastUsedAt);
});

test('changes apply only over older marks; removals keep their mark', async (t) => {
  const { url, db, a } = await setup(t);
  const client = rm(url, a.key);
  const liveId = randomUUID();
  await client.full(liveId, 5, [{ kind: 'participant', rowId: 1, data: driver('Ann', 50000) }]);

  await client.delta(liveId, [
    { id: 7, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 48000) },
    {
      id: 8,
      kind: 'run',
      rowId: 9,
      deleted: false,
      data: { participantId: 1, runNumber: 1, status: 'F', rawMs: 48000, totalMs: 48000 },
    },
  ]);
  // A retry and an older change that arrives late change nothing.
  await client.delta(liveId, [
    { id: 6, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 99999) },
    {
      id: 8,
      kind: 'run',
      rowId: 9,
      deleted: false,
      data: { participantId: 1, runNumber: 1, status: 'F', rawMs: 1 },
    },
  ]);
  let rows = rowsOf(db, a.club.id, liveId) ?? {};
  assert.equal(rows['participant:1']?.bestMs, 48000);
  assert.equal(rows['run:9']?.rawMs, 48000);

  await client.delta(liveId, [{ id: 12, kind: 'run', rowId: 9, deleted: true, data: null }]);
  const late = await client.delta(liveId, [
    {
      id: 11,
      kind: 'run',
      rowId: 9,
      deleted: false,
      data: { participantId: 1, runNumber: 1, status: 'F' },
    },
  ]);
  assert.equal(late.status, 200);
  rows = rowsOf(db, a.club.id, liveId) ?? {};
  assert.equal(rows['run:9'], undefined, 'a late update does not bring a removed row back');

  // A late delta older than the last whole send can't add a row that send left out.
  await client.full(liveId, 30, [{ kind: 'participant', rowId: 1, data: driver('Ann', 48000) }]);
  await client.delta(liveId, [
    { id: 29, kind: 'participant', rowId: 5, deleted: false, data: driver('Late', 1) },
  ]);
  assert.equal(rowsOf(db, a.club.id, liveId)?.['participant:5'], undefined);

  // A whole send older than what was applied is ignored, without asking for a resync.
  const stale = await client.full(liveId, 9, []);
  assert.equal(stale.body.events[0].resync, false);
  assert.ok(rowsOf(db, a.club.id, liveId)?.['participant:1']);
});

test('a delta for an unknown event or another epoch asks for the whole event', async (t) => {
  const { url, db, a } = await setup(t);
  const liveId = randomUUID();
  const client = rm(url, a.key);
  const unknown = await client.delta(liveId, [
    { id: 3, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 1) },
  ]);
  assert.equal(unknown.status, 200);
  assert.deepEqual(unknown.body.events, [{ liveId, url: null, resync: true }]);
  assert.equal(eventsRepo(db).get(a.club.id, liveId), null);

  await client.full(liveId, 100, [{ kind: 'participant', rowId: 1, data: driver('Ann', 50000) }]);
  // RM restored a backup: new epoch, and its change ids start lower again.
  const restored = rm(url, a.key);
  const delta = await restored.delta(liveId, [
    { id: 4, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 1) },
  ]);
  assert.equal(delta.body.events[0].resync, true);
  assert.equal(rowsOf(db, a.club.id, liveId)?.['participant:1']?.bestMs, 50000);

  // Its whole send replaces the event, even with lower ids.
  await restored.full(liveId, 4, [{ kind: 'participant', rowId: 2, data: driver('Bo', 47000) }]);
  assert.deepEqual(Object.keys(rowsOf(db, a.club.id, liveId) ?? {}), ['participant:2']);
  // And the old install's deltas are now the ones refused.
  const old = await client.delta(liveId, [
    { id: 101, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 1) },
  ]);
  assert.equal(old.body.events[0].resync, true);
  await restored.delta(liveId, [
    { id: 5, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 46000) },
  ]);
  assert.equal(rowsOf(db, a.club.id, liveId)?.['participant:1']?.bestMs, 46000);
});

test('removing the event keeps a watermark until a newer whole send', async (t) => {
  const { url, db, a } = await setup(t);
  const client = rm(url, a.key);
  const liveId = randomUUID();
  await client.full(liveId, 1, [{ kind: 'participant', rowId: 1, data: driver('Ann', 50000) }]);
  await client.delta(liveId, [{ id: 5, kind: 'event', rowId: 0, deleted: true, data: null }]);
  assert.equal(eventsRepo(db).get(a.club.id, liveId)?.removedAt, 5);
  await client.delta(liveId, [
    { id: 4, kind: 'participant', rowId: 3, deleted: false, data: driver('Cy', 1) },
  ]);
  assert.equal(rowsOf(db, a.club.id, liveId)?.['participant:3'], undefined);
  await client.full(liveId, 6, [{ kind: 'participant', rowId: 1, data: driver('Ann', 50000) }]);
  assert.equal(eventsRepo(db).get(a.club.id, liveId)?.removedAt, null);
});

test('only results-sheet fields are stored; a bad change refuses the whole request', async (t) => {
  const { url, db, a } = await setup(t);
  const client = rm(url, a.key);
  const liveId = randomUUID();
  const res = await client.full(liveId, 1, [
    {
      kind: 'participant',
      rowId: 1,
      data: { ...driver('Ann', 1), email: 'ann@example.org', memberId: 'M123', notes: 'paid' },
    },
  ]);
  assert.equal(res.status, 200);
  const stored = rowsOf(db, a.club.id, liveId)?.['participant:1'] ?? {};
  for (const field of ['email', 'memberId', 'notes']) assert.equal(field in stored, false, field);

  // Stats keep only RM's categories, each with a participant and a time or count.
  await client.delta(liveId, [
    {
      id: 2,
      kind: 'stats',
      rowId: 0,
      deleted: false,
      data: {
        ttod: { participantId: 1, ms: 45000, email: 'ann@example.org' },
        coneKiller: { participantId: 1, count: 3 },
        phoneList: ['555-0100'],
      },
    },
  ]);
  const stats = rowsOf(db, a.club.id, liveId)?.['stats:0'];
  assert.deepEqual(stats?.ttod, { participantId: 1, ms: 45000 });
  assert.deepEqual(stats?.coneKiller, { participantId: 1, count: 3 });
  assert.deepEqual(stats?.pax, { participantId: null, ms: 0 });
  assert.equal(stats && 'phoneList' in stats, false);

  const other = randomUUID();
  const bad = await client.send([
    {
      liveId: other,
      full: true,
      changes: [{ id: 2, kind: 'event', rowId: 0, deleted: false, data: EVENT }],
    },
    {
      liveId,
      full: false,
      changes: [{ id: 3, kind: 'run', rowId: 1, deleted: false, data: { status: 'X' } }],
    },
  ]);
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'validation');
  assert.equal(eventsRepo(db).get(a.club.id, other), null, 'nothing from a refused batch is kept');

  for (const body of [
    { protocol: 2, epoch: client.epoch, events: [] },
    { protocol: 1, epoch: 'not-a-uuid', events: [] },
    {
      protocol: 1,
      epoch: client.epoch,
      events: [
        {
          liveId: other,
          full: true,
          changes: [
            { id: 1, kind: 'event', rowId: 0, deleted: false, data: EVENT },
            { id: 2, kind: 'participant', rowId: 1, deleted: false, data: driver('A', 1) },
          ],
        },
      ],
    },
    { protocol: 1, epoch: client.epoch, events: [{ liveId: other, full: true, changes: [] }] },
  ]) {
    const r = await apiClient(url).post('/ingest', body, { authorization: `Bearer ${a.key}` });
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal((await apiClient(url).post('/ingest', {})).status, 401, 'key checked first');
});

test('one club’s key never touches another club’s events', async (t) => {
  const { url, db, a } = await setup(t);
  const b = addClub(db, 'oreg');
  const liveId = randomUUID();
  await rm(url, a.key).full(liveId, 50, [
    { kind: 'participant', rowId: 1, data: driver('Ann', 1) },
  ]);
  // Club B sends the same liveId: it gets its own event, and A's is untouched.
  const res = await rm(url, b.key).full(liveId, 60, []);
  assert.equal(res.body.events[0].url, 'http://oreg.axti.test/e/2027-04-11-season-opener');
  assert.deepEqual(Object.keys(rowsOf(db, a.club.id, liveId) ?? {}), ['participant:1']);
  assert.deepEqual(rowsOf(db, b.club.id, liveId), {});
  const delta = await rm(url, b.key).delta(liveId, [
    { id: 70, kind: 'participant', rowId: 1, deleted: true, data: null },
  ]);
  assert.equal(delta.body.events[0].resync, true, 'B’s new epoch is not A’s');
  assert.ok(rowsOf(db, a.club.id, liveId)?.['participant:1']);
});

test('RM’s gzip bodies are accepted, and oversized ones get 413', async (t) => {
  const { url, db, a } = await setup(t);
  const liveId = randomUUID();
  const body = gzipSync(
    JSON.stringify({
      protocol: 1,
      epoch: randomUUID(),
      events: [
        {
          liveId,
          full: true,
          changes: [{ id: 1, kind: 'event', rowId: 0, deleted: false, data: EVENT }],
        },
      ],
    }),
  );
  /** @param {Buffer} payload @param {Record<string, string>} [extra] */
  const send = (payload, extra = {}) =>
    new Promise((resolve, reject) => {
      const u = new URL(url);
      const req = httpRequest(
        {
          hostname: u.hostname,
          port: u.port,
          path: '/api/v1/ingest',
          method: 'POST',
          headers: {
            host: 'live.axti.test',
            authorization: `Bearer ${a.key}`,
            'content-type': 'application/json',
            'content-encoding': 'gzip',
            'content-length': String(payload.length),
            ...extra,
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end(payload);
    });
  assert.equal(await send(body), 200);
  // A small body that inflates past the limit is stopped while inflating.
  const bomb = gzipSync(Buffer.alloc(60 * 1024 * 1024, 0x20));
  assert.ok(bomb.length < 1024 * 1024);
  assert.equal(await send(bomb), 413);
  assert.ok(eventsRepo(db).get(a.club.id, liveId));
  // A chunked body (no Content-Length) is counted as it arrives.
  const chunked = await new Promise((resolve) => {
    const u = new URL(url);
    const req = httpRequest(
      {
        hostname: u.hostname,
        port: u.port,
        path: '/api/v1/ingest',
        method: 'POST',
        headers: {
          host: 'live.axti.test',
          authorization: `Bearer ${a.key}`,
          'content-type': 'application/json',
          'transfer-encoding': 'chunked',
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on('error', () => resolve(413));
    const piece = Buffer.alloc(256 * 1024, 0x20);
    for (let i = 0; i < 24; i++) req.write(piece);
    req.end();
  });
  assert.equal(chunked, 413);
  // Without a valid key, the body isn't even read: not-gzip data still gets 401.
  assert.equal(await send(Buffer.from('not gzip'), { authorization: 'Bearer nope' }), 401);
  assert.equal(await send(Buffer.from('not gzip')), 400);
  assert.equal(await send(body, { 'content-encoding': 'br' }), 415);
  const big = await new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = httpRequest(
      {
        hostname: u.hostname,
        port: u.port,
        path: '/api/v1/ingest',
        method: 'POST',
        headers: {
          host: 'live.axti.test',
          authorization: `Bearer ${a.key}`,
          'content-type': 'application/json',
          'content-length': String(6 * 1024 * 1024),
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on('error', () => resolve(413));
    req.end();
    void reject;
  });
  assert.equal(big, 413);
});
