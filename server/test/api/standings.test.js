// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { apiClient } from '../helpers/client.js';
import { addClub, EVENT, rm } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// Season standings (L14): RM sends each season whole with its club key; the club's address shows
// them. Names and points only.

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const a = addClub(db, 'nwr');
  const b = addClub(db, 'oreg');
  server.running.app.locals.directory.refresh();
  return { ...server, db, a, b };
}

/** A season of two events: the first published on live, the second not. */
function season(epoch = randomUUID(), seq = 1, liveId = randomUUID()) {
  return {
    protocol: 1,
    rmVersion: '3.1.0',
    epoch,
    seq,
    year: 2027,
    season: { name: '2027 Championship', classMaxEvents: 1, paxMaxEvents: 0, eventsToQualify: 2 },
    events: [
      { liveId, date: '2027-04-11', name: 'Season Opener', eventNumber: 1 },
      { liveId: null, date: '2027-05-09', name: 'Points #2', eventNumber: 2 },
    ],
    boards: {
      class: [
        {
          name: 'Sam Driver',
          classKey: 'SS',
          rank: 1,
          priorRank: 2,
          totalE3: 190000,
          totalWithDropsE3: 100000,
          eventCount: 2,
          qualified: true,
          points: [90000, 100000],
          dropped: [0],
          memberId: 77, // not part of the contract: dropped
          email: 'sam@example.com',
        },
      ],
      pax: [
        {
          name: 'Sam Driver',
          rank: 1,
          priorRank: null,
          totalE3: 95000,
          totalWithDropsE3: 95000,
          eventCount: 1,
          qualified: false,
          points: [95000, null],
        },
      ],
    },
  };
}

const auth = (/** @type {string} */ key) => ({ authorization: `Bearer ${key}` });

test('RM sends a season’s standings and the club’s address shows them, names and points only', async (t) => {
  const { url, db, a } = await setup(t);
  const liveId = randomUUID();
  // The first event is on live, so its column links to its page.
  assert.equal((await rm(url, a.key).full(liveId, 1, [], EVENT)).status, 200);
  const body = season(randomUUID(), 1, liveId);

  const sent = await apiClient(url).post('/standings', body, auth(a.key));
  assert.equal(sent.status, 200);
  assert.deepEqual(sent.body, {
    ok: true,
    applied: true,
    url: 'http://nwr.axti.test/standings/2027',
  });

  const club = apiClient(url, { host: 'nwr.axti.test' });
  assert.deepEqual(
    (await club.get('/standings')).body.seasons.map((/** @type {any} */ s) => [s.year, s.name]),
    [[2027, '2027 Championship']],
  );
  const shown = (await club.get('/standings/2027')).body;
  assert.equal(shown.year, 2027);
  assert.equal(shown.season.eventsToQualify, 2);
  assert.match(shown.events[0].url, /^\/e\/[a-z0-9-]+$/);
  assert.equal(shown.events[1].url, null);
  assert.equal('liveId' in shown.events[0], false);
  const sam = shown.boards.class[0];
  assert.deepEqual(sam.points, [90000, 100000]);
  assert.deepEqual(sam.dropped, [0]);
  assert.equal('memberId' in sam, false);
  assert.equal('email' in sam, false);
  assert.deepEqual(shown.boards.ladies, []);
  assert.doesNotMatch(
    JSON.stringify(db.prepare('SELECT data FROM season_standings').all()),
    /sam@example|memberId/,
  );

  // Another club sees nothing; the platform has no such page.
  assert.deepEqual(
    (await apiClient(url, { host: 'oreg.axti.test' }).get('/standings')).body.seasons,
    [],
  );
  assert.equal(
    (await apiClient(url, { host: 'oreg.axti.test' }).get('/standings/2027')).status,
    404,
  );
  assert.equal((await apiClient(url).get('/standings/2027')).status, 404);
  assert.equal((await club.get('/standings/1800')).status, 404);
});

test('an older send is ignored; a new epoch always wins; a removal sticks', async (t) => {
  const { url, a } = await setup(t);
  const api = apiClient(url);
  const club = apiClient(url, { host: 'nwr.axti.test' });
  const epoch = randomUUID();
  const rename = (/** @type {any} */ b, /** @type {string} */ name) => ({
    ...b,
    season: { ...b.season, name },
  });

  assert.equal(
    (await api.post('/standings', rename(season(epoch, 5), 'Five'), auth(a.key))).body.applied,
    true,
  );
  const late = await api.post('/standings', rename(season(epoch, 4), 'Four'), auth(a.key));
  assert.equal(late.status, 200);
  assert.equal(late.body.applied, false);
  assert.equal((await club.get('/standings/2027')).body.season.name, 'Five');

  // A restore starts a new epoch, whose numbers may start lower.
  const restored = randomUUID();
  assert.equal(
    (await api.post('/standings', rename(season(restored, 1), 'Restored'), auth(a.key))).body
      .applied,
    true,
  );
  assert.equal((await club.get('/standings/2027')).body.season.name, 'Restored');

  // RM takes the season off; a send from before the removal can't bring it back.
  const removed = await api.del(
    '/standings/2027',
    { protocol: 1, epoch: restored, seq: 3 },
    auth(a.key),
  );
  assert.deepEqual(removed.body, { ok: true, applied: true });
  assert.equal((await club.get('/standings/2027')).status, 404);
  assert.deepEqual((await club.get('/standings')).body.seasons, []);
  assert.equal(
    (await api.post('/standings', season(restored, 2), auth(a.key))).body.applied,
    false,
  );
  assert.equal((await club.get('/standings/2027')).status, 404);
  assert.equal((await api.post('/standings', season(restored, 4), auth(a.key))).body.applied, true);
  assert.equal((await club.get('/standings/2027')).status, 200);
});

test('standings sends are validated (400) and need the club key (401), on the platform only', async (t) => {
  const { url, a } = await setup(t);
  const api = apiClient(url);
  assert.equal((await api.post('/standings', season())).status, 401);
  assert.equal((await api.post('/standings', season(), auth(`rml_${'x'.repeat(43)}`))).status, 401);
  assert.equal(
    (await api.del('/standings/2027', { protocol: 1, epoch: randomUUID(), seq: 1 })).status,
    401,
  );
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).post('/standings', season(), auth(a.key)))
      .status,
    404,
  );

  const bad = [
    { ...season(), year: 'twenty' },
    { ...season(), epoch: 'not-a-uuid' },
    { ...season(), seq: -1 },
    { ...season(), events: [{ liveId: null, date: 'April 11' }] },
    // One points value per event.
    { ...season(), boards: { class: [{ ...season().boards.class[0], points: [1] }] } },
    { ...season(), boards: { class: [{ ...season().boards.class[0], dropped: [5] }] } },
    { ...season(), boards: { class: [{ ...season().boards.class[0], rank: 0 }] } },
  ];
  for (const body of bad) {
    const res = await api.post('/standings', body, auth(a.key));
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 120));
    assert.equal(res.body.error.code, 'validation');
  }
  assert.equal(
    (await api.del('/standings/2027', { protocol: 1, seq: 1 }, auth(a.key))).status,
    400,
  );
});

test('the route’s other spellings are parsed too, never a 500', async (t) => {
  const { url, a } = await setup(t);
  for (const path of ['/standings/', '/STANDINGS', '/Standings/']) {
    const res = await apiClient(url).post(path, season(), auth(a.key));
    assert.equal(res.status, 200, path);
  }
  assert.equal((await apiClient(url).post('/INGEST/', { protocol: 1 }, auth(a.key))).status, 400);
});

test('a standings send may be gzip’d, like ingest', async (t) => {
  const { url, a, running } = await setup(t);
  const raw = gzipSync(JSON.stringify(season()));
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        port: running.port,
        path: '/api/v1/standings',
        method: 'POST',
        headers: {
          host: 'live.axti.test',
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          authorization: `Bearer ${a.key}`,
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      },
    );
    req.on('error', reject);
    req.end(raw);
  });
  assert.equal(status, 200);
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).get('/standings/2027')).status,
    200,
  );
});
