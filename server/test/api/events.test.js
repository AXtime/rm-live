// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { eventsRepo } from '../../src/db/repos/events.js';
import { apiClient } from '../helpers/client.js';
import { addClub, driver, EVENT, rm } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// The public read API (SY-12) and live updates (SO-01..05).

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const a = addClub(db, 'nwr');
  const refresh = () => server.running.app.locals.directory.refresh();
  refresh();
  return { ...server, db, a, refresh, client: rm(server.url, a.key) };
}

/**
 * A viewer's socket on a club's address.
 * @param {import('node:test').TestContext} t
 * @param {string} url
 * @param {string} host
 */
function viewer(t, url, host) {
  const socket = connect(url, {
    transports: ['websocket'],
    extraHeaders: { host },
    reconnection: false,
    forceNew: true,
  });
  t.after(() => socket.close());
  /** @type {any[]} */
  const updates = [];
  socket.on('update', (u) => updates.push(u));
  return {
    socket,
    updates,
    /** @param {string} pathId @returns {Promise<any>} */
    join: (pathId) => socket.timeout(2000).emitWithAck('join', pathId),
    /** Wait until `n` updates have arrived. @param {number} n */
    async waitFor(n) {
      for (let i = 0; i < 100 && updates.length < n; i++)
        await new Promise((r) => setTimeout(r, 20));
      return updates;
    },
  };
}

test('the club’s events and one event’s results, on the club’s own address', async (t) => {
  const { url, db, client, refresh } = await setup(t);
  const liveId = randomUUID();
  await client.full(liveId, 5, [
    { kind: 'participant', rowId: 1, data: driver('Ann', 45000) },
    {
      kind: 'run',
      rowId: 7,
      data: { participantId: 1, runNumber: 1, status: 'F', rawMs: 45000, totalMs: 45000 },
    },
    { kind: 'stats', rowId: 0, data: { ttod: { participantId: 1, ms: 45000 } } },
  ]);
  await rm(url, addClub(db, 'oreg').key).full(randomUUID(), 1);
  refresh();

  const club = apiClient(url, { host: 'nwr.axti.test' });
  const list = await club.get('/events');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.events.map((/** @type {any} */ e) => e.pathId),
    ['2027-04-11-season-opener'],
  );
  assert.deepEqual(Object.keys(list.body.events[0]).sort(), [
    'combinedTop',
    'date',
    'entries',
    'eventNumber',
    'locationName',
    'multiDay',
    'name',
    'pathId',
    'seasonName',
    'topTime',
    'updatedAt',
  ]);
  // For the club home: how many drivers, and who set the top time (results-sheet fields only).
  assert.equal(list.body.events[0].entries, 1);
  assert.deepEqual(list.body.events[0].topTime, {
    firstName: 'Ann',
    lastName: 'Driver',
    carNumber: '42',
    className: 'SS',
    ms: 45000,
  });

  const one = await club.get('/events/2027-04-11-season-opener');
  assert.equal(one.status, 200);
  assert.equal(one.body.seq, 1);
  assert.equal(one.body.event.name, EVENT.name);
  assert.deepEqual(one.body.event.runGroups, EVENT.runGroups);
  for (const hidden of ['id', 'liveId', 'epoch', 'maxMark', 'clubId']) {
    assert.equal(hidden in one.body.event, false, hidden);
  }
  assert.equal(one.body.participants[0].id, 1);
  assert.equal(one.body.participants[0].bestMs, 45000);
  assert.equal(one.body.runs[0].id, 7);
  assert.deepEqual(one.body.stats.ttod, { participantId: 1, ms: 45000 });

  // Not on the platform, not on another club's address, and nothing for a bad address.
  assert.equal((await apiClient(url).get('/events')).status, 404);
  // The other club has an event at the same address: its own, without Ann.
  const other = apiClient(url, { host: 'oreg.axti.test' });
  const theirs = await other.get('/events/2027-04-11-season-opener');
  assert.deepEqual(theirs.body.participants, []);
  const theirList = (await other.get('/events')).body.events;
  assert.equal(theirList[0].entries, 0);
  assert.equal(theirList[0].topTime, null);
  assert.equal((await other.get('/events/2027-04-12-other')).status, 404);
  assert.equal((await club.get('/events/NOT_AN_ADDRESS')).status, 400);
  assert.equal((await club.get('/events?limit=0')).status, 400);

  // The top time's driver removed: no top time rather than a nameless one.
  await client.delta(liveId, [{ id: 8, kind: 'participant', rowId: 1, deleted: true, data: null }]);
  const after = (await club.get('/events')).body.events[0];
  assert.equal(after.entries, 0);
  assert.equal(after.topTime, null);

  // An event RM removed is gone from both.
  await client.delta(liveId, [{ id: 9, kind: 'event', rowId: 0, deleted: true, data: null }]);
  assert.deepEqual((await club.get('/events')).body.events, []);
  assert.equal((await club.get('/events/2027-04-11-season-opener')).status, 404);
});

test('every season of a club with more than 200 events, and each season’s events', async (t) => {
  const { url, db, a } = await setup(t);
  const events = eventsRepo(db);
  // 220 events: ten per season from 2005 to 2026, the 2026 ones named "Summer series", and one
  // event with no season name (grouped by its year). Old-site imports look like this.
  /** @param {number} clubId @param {string} date @param {string} seasonName @param {number} n */
  const add = (clubId, date, seasonName, n) => {
    const e = events.insert({ clubId, liveId: randomUUID(), pathId: `${date}-e${n}`, epoch: 'x' });
    events.setFields(e.id, { ...EVENT, date, seasonName, eventNumber: n, name: '' }, 1);
    return e;
  };
  for (let year = 2005; year <= 2026; year++) {
    for (let n = 1; n <= 10; n++) {
      const date = `${year}-${String(n + 2).padStart(2, '0')}-10`;
      add(a.club.id, date, year === 2026 ? 'Summer series' : String(year), n);
    }
  }
  add(a.club.id, '2004-06-01', '', 1);
  events.setHidden(add(a.club.id, '2003-06-01', '2003', 1).id, true);
  add(addClub(db, 'oreg').club.id, '2002-06-01', '2002', 1);

  const club = apiClient(url, { host: 'nwr.axti.test' });
  const seasons = (await club.get('/events/seasons')).body.seasons;
  assert.equal(seasons.length, 23, 'every season, not only those of the newest 200');
  assert.deepEqual(seasons[0], {
    season: 'Summer series',
    events: 10,
    firstDate: '2026-03-10',
    lastDate: '2026-12-10',
  });
  assert.deepEqual(seasons.at(-1), {
    season: '2004',
    events: 1,
    firstDate: '2004-06-01',
    lastDate: '2004-06-01',
  });
  assert.equal(
    seasons.some((/** @type {any} */ s) => ['2003', '2002'].includes(s.season)),
    false,
    'no hidden events, nothing of another club',
  );

  // The newest list stops at 200; a season's list reaches back past it.
  assert.equal((await club.get('/events?limit=200')).body.events.length, 200);
  const old = (await club.get('/events?season=2005')).body.events;
  assert.equal(old.length, 10);
  assert.equal(old[0].date, '2005-12-10', 'newest first');
  assert.equal(old[0].entries, 0);
  assert.deepEqual(
    (await club.get('/events?season=2004')).body.events.map((/** @type {any} */ e) => e.date),
    ['2004-06-01'],
    'an event with no season name is in its year',
  );
  const named = await club.get(`/events?season=${encodeURIComponent('Summer series')}&limit=3`);
  assert.equal(named.body.events.length, 3);
  assert.deepEqual((await club.get('/events?season=2003')).body.events, []);
  assert.deepEqual((await club.get('/events?season=2002')).body.events, [], 'only this club’s');

  // Bad lists, and none on the platform.
  assert.equal((await club.get('/events?season=')).status, 400);
  assert.equal((await club.get(`/events?season=${'x'.repeat(201)}`)).status, 400);
  assert.equal((await club.get('/events?season=2005&season=2006')).status, 400);
  assert.equal((await club.get('/events?season=2005&limit=201')).status, 400);
  assert.equal((await apiClient(url).get('/events/seasons')).status, 404);
});

test('viewers get each change with its update number, and a whole send says reload', async (t) => {
  const { url, client } = await setup(t);
  const liveId = randomUUID();
  await client.full(liveId, 5, [{ kind: 'participant', rowId: 1, data: driver('Ann', 50000) }]);
  const pathId = '2027-04-11-season-opener';

  const v = viewer(t, url, 'nwr.axti.test');
  assert.deepEqual(await v.join(pathId), { ok: true, seq: 1 });

  await client.delta(liveId, [
    { id: 6, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 49000) },
    { id: 7, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 48000) },
    { id: 8, kind: 'run', rowId: 3, deleted: true, data: null },
  ]);
  // A retry changes nothing, so nobody hears about it.
  await client.delta(liveId, [
    { id: 7, kind: 'participant', rowId: 1, deleted: false, data: driver('Ann', 48000) },
  ]);
  await client.full(liveId, 20, []);
  const updates = await v.waitFor(2);
  assert.equal(updates.length, 2);
  assert.equal(updates[0].seq, 2);
  assert.equal(updates[0].full, false);
  assert.deepEqual(
    updates[0].rows.map((/** @type {any} */ r) => [r.kind, r.id, r.data?.bestMs ?? null]),
    [
      ['participant', 1, 48000],
      ['run', 3, null],
    ],
  );
  assert.equal(updates[0].rows[0].data.email, undefined);
  assert.deepEqual({ seq: updates[1].seq, full: updates[1].full }, { seq: 3, full: true });
  // The HTTP snapshot carries the same number, so a viewer can tell what it has.
  const snap = await apiClient(url, { host: 'nwr.axti.test' }).get(`/events/${pathId}`);
  assert.equal(snap.body.seq, 3);

  // RM retrying the same whole send changes nothing, so viewers aren't told to reload.
  await client.full(liveId, 20, []);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(v.updates.length, 2);
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).get(`/events/${pathId}`)).body.seq,
    3,
  );
});

test('joining is limited to the address’s own club and a few events', async (t) => {
  const { url, db, client, refresh } = await setup(t);
  for (let i = 0; i < 4; i++) {
    await client.send([
      {
        liveId: randomUUID(),
        full: true,
        changes: [
          {
            id: 1,
            kind: 'event',
            rowId: 0,
            deleted: false,
            data: { ...EVENT, name: `Event ${i}` },
          },
        ],
      },
    ]);
  }
  const b = addClub(db, 'oreg');
  refresh();
  await rm(url, b.key).send([
    {
      liveId: randomUUID(),
      full: true,
      changes: [
        { id: 1, kind: 'event', rowId: 0, deleted: false, data: { ...EVENT, name: 'Theirs' } },
      ],
    },
  ]);

  const v = viewer(t, url, 'nwr.axti.test');
  assert.deepEqual(await v.join('2027-04-11-theirs'), { ok: false, error: 'not_found' });
  assert.equal((await v.join('2027-04-11-event-0')).ok, true);
  assert.equal((await v.join('2027-04-11-event-1')).ok, true);
  assert.equal((await v.join('2027-04-11-event-2')).ok, true);
  assert.deepEqual(await v.join('2027-04-11-event-3'), { ok: false, error: 'too_many_events' });
  v.socket.emit('leave', '2027-04-11-event-0');
  assert.equal((await v.join('2027-04-11-event-3')).ok, true);
  assert.deepEqual(await v.join(/** @type {any} */ ({ evil: true })), {
    ok: false,
    error: 'validation',
  });

  // Updates for another club's event never reach this viewer.
  await rm(url, b.key).send([]);
  // Sockets on the platform or an unknown club are refused.
  for (const host of ['live.axti.test', 'nobody.axti.test']) {
    const s = connect(url, {
      transports: ['websocket'],
      extraHeaders: { host },
      reconnection: false,
      forceNew: true,
    });
    t.after(() => s.close());
    const error = await new Promise((resolve) => s.on('connect_error', (e) => resolve(e.message)));
    assert.equal(error, 'not_found');
  }
});

test('announcements and the run group on course reach the event and its viewers (A6)', async (t) => {
  const { url, client } = await setup(t);
  const club = apiClient(url, { host: 'nwr.axti.test' });
  const liveId = randomUUID();
  const path = '2027-04-11-season-opener';
  const event = async () => (await club.get(`/events/${path}`)).body.event;

  // An RM that doesn't send them.
  await client.full(liveId, 5);
  assert.equal((await event()).currentRunGroupId, null);
  assert.deepEqual((await event()).announcements, []);

  const v = viewer(t, url, 'nwr.axti.test');
  await v.join(path);
  const toBlue = { id: 1, text: 'Head to grid', runGroupId: 1, at: 1000, showUntil: 2000 };
  const toAll = { id: 2, text: 'Lunch at noon', runGroupId: null, at: 1500, showUntil: 3000 };
  const change = (/** @type {number} */ id, /** @type {Record<string, unknown>} */ data) =>
    client.delta(liveId, [
      { id, kind: 'event', rowId: 0, deleted: false, data: { ...EVENT, ...data } },
    ]);
  // Only the fields the protocol lists are kept.
  await change(6, {
    currentRunGroupId: 1,
    announcements: [toAll, { ...toBlue, createdBy: 'tk@example.org' }],
  });
  const [update] = await v.waitFor(1);
  assert.equal(update.full, false);
  assert.equal(update.event.currentRunGroupId, 1);
  assert.deepEqual(update.event.announcements, [toAll, toBlue]);
  assert.equal((await event()).currentRunGroupId, 1);
  assert.deepEqual((await event()).announcements, [toAll, toBlue]);
  // The list of events doesn't carry them.
  assert.equal('announcements' in (await club.get('/events')).body.events[0], false);

  // Removed on RM: simply left out.
  await change(7, { announcements: [toAll] });
  assert.deepEqual((await event()).announcements, [toAll]);
  assert.equal((await event()).currentRunGroupId, null);

  // More or longer than the protocol allows is refused, and nothing changes.
  for (const announcements of [
    Array.from({ length: 21 }, (_, i) => ({ ...toAll, id: i })),
    [{ ...toAll, text: 'x'.repeat(281) }],
    [{ ...toAll, showUntil: 'noon' }],
  ]) {
    assert.equal((await change(8, { announcements })).status, 400);
  }
  assert.deepEqual((await event()).announcements, [toAll]);
});
