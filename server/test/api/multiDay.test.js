// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { apiClient } from '../helpers/client.js';
import { addClub, driver, EVENT, rm } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// Multi-day events (L22, sync-protocol "Multi-day events"): the days link to each other, day 2
// carries RM's combined results, and the combined board gets day 1's drivers who didn't come back.

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const a = addClub(db, 'nwr');
  server.running.app.locals.directory.refresh();
  return {
    ...server,
    db,
    client: rm(server.url, a.key),
    club: apiClient(server.url, { host: 'nwr.axti.test' }),
  };
}

const SAT = randomUUID();
const SUN = randomUUID();

/** @param {number} dayNumber @param {(string | null)[]} liveIds */
const multiDay = (dayNumber, liveIds = [SAT, SUN]) => ({
  name: 'Spring Weekend',
  dayNumber,
  pointsFrom: 'combined',
  missingDay: 'unranked',
  days: liveIds.map((liveId, i) => ({
    liveId,
    date: `2027-04-1${1 + i}`,
    name: i ? 'Sunday' : 'Saturday',
  })),
});

/** @param {number} dayNumber */
const dayEvent = (dayNumber) => ({
  ...EVENT,
  name: dayNumber === 1 ? 'Saturday' : 'Sunday',
  date: `2027-04-1${dayNumber}`,
  multiDay: multiDay(dayNumber),
});

/**
 * A day-2 entry with RM's combined fields.
 * @param {string} first @param {number} bestMs @param {object} combined
 */
const day2 = (first, bestMs, combined) => ({ ...driver(first, bestMs), ...combined });

async function sendWeekend(/** @type {ReturnType<typeof rm>} */ client) {
  await client.full(
    SAT,
    5,
    [
      { kind: 'participant', rowId: 1, data: driver('Ann', 50000) },
      { kind: 'participant', rowId: 2, data: driver('Bob', 51000) },
      { kind: 'participant', rowId: 3, data: driver('Cat', 49000) },
    ],
    dayEvent(1),
  );
  await client.full(
    SUN,
    6,
    [
      {
        kind: 'participant',
        rowId: 11,
        data: day2('Ann', 45000, {
          combinedMs: 95000,
          combinedPaxMs: 79135,
          combinedDays: 2,
          rankCombinedOverall: 1,
          rankCombinedPax: 1,
          rankCombinedClass: 1,
          combinedFlags: 0,
          dayBestMs: [50000, 45000],
          dayBestPaxMs: [41650, 37485],
          previousDayId: 1,
        }),
      },
      {
        kind: 'participant',
        rowId: 12,
        data: day2('Bob', 46000, {
          combinedMs: 97000,
          combinedDays: 2,
          rankCombinedOverall: 2,
          diffCombinedOverallMs: 2000,
          dayBestMs: [51000, 46000],
          dayBestPaxMs: [42483, 38318],
          previousDayId: 2,
        }),
      },
      {
        kind: 'participant',
        rowId: 13,
        data: day2('Dee', 47000, {
          combinedMs: 47000,
          combinedDays: 1,
          combinedFlags: 2,
          dayBestMs: [0, 47000],
          dayBestPaxMs: [0, 39151],
          previousDayId: null,
        }),
      },
    ],
    dayEvent(2),
  );
}

test('the days of a multi-day event link to each other, by address', async (t) => {
  const { club, client } = await setup(t);
  await sendWeekend(client);
  const sun = (await club.get('/events/2027-04-12-sunday')).body;
  assert.deepEqual(sun.event.multiDay, {
    name: 'Spring Weekend',
    dayNumber: 2,
    dayCount: 2,
    pointsFrom: 'combined',
    missingDay: 'unranked',
    days: [
      { dayNumber: 1, date: '2027-04-11', name: 'Saturday', pathId: '2027-04-11-saturday' },
      { dayNumber: 2, date: '2027-04-12', name: 'Sunday', pathId: '2027-04-12-sunday' },
    ],
  });
  assert.equal(JSON.stringify(sun.event).includes(SAT), false, 'no live ids on public pages');
  const sat = (await club.get('/events/2027-04-11-saturday')).body;
  assert.equal(sat.event.multiDay.dayNumber, 1);
  assert.deepEqual(sat.notBack, [], 'day 1 has no combined board');
  // A plain event says it isn't a day.
  await client.full(randomUUID(), 7, [], { ...EVENT, date: '2027-05-01', name: 'Solo' });
  const solo = (await club.get('/events/2027-05-01-solo')).body;
  assert.equal(solo.event.multiDay, null);
  assert.deepEqual(solo.notBack, []);
});

test('day 2 keeps RM’s combined results and lists day 1’s drivers who didn’t come back', async (t) => {
  const { club, client } = await setup(t);
  await sendWeekend(client);
  const sun = (await club.get('/events/2027-04-12-sunday')).body;
  const ann = sun.participants.find((/** @type {any} */ p) => p.id === 11);
  assert.equal(ann.combinedMs, 95000);
  assert.equal(ann.rankCombinedOverall, 1);
  assert.deepEqual(ann.dayBestMs, [50000, 45000]);
  assert.equal(ann.previousDayId, 1);
  // Only Cat (day 1, no Sunday entry pointing back to her) is missing a day.
  assert.deepEqual(
    sun.notBack.map((/** @type {any} */ p) => [p.id, p.firstName, p.dayNumber, p.pathId]),
    [[3, 'Cat', 1, '2027-04-11-saturday']],
  );
  assert.deepEqual(sun.notBack[0].dayBestMs, [49000, 0]);
  assert.deepEqual(sun.notBack[0].dayBestPaxMs, [0, 0]);
  // Day 1's entries carry no combined fields.
  const sat = (await club.get('/events/2027-04-11-saturday')).body;
  assert.equal('combinedMs' in sat.participants[0], false);
  assert.equal('dayBestMs' in sat.participants[0], false);
});

test('the club’s event list says which events are days, and who leads the combined results', async (t) => {
  const { club, client } = await setup(t);
  await sendWeekend(client);
  const { events } = (await club.get('/events')).body;
  assert.deepEqual(
    events.map((/** @type {any} */ e) => [e.pathId, e.multiDay?.dayNumber]),
    [
      ['2027-04-12-sunday', 2],
      ['2027-04-11-saturday', 1],
    ],
  );
  assert.deepEqual(events[0].combinedTop, {
    firstName: 'Ann',
    lastName: 'Driver',
    carNumber: '42',
    className: 'SS',
    ms: 95000,
  });
  assert.equal(events[1].combinedTop, null);
  assert.deepEqual(
    events[1].multiDay.days.map((/** @type {any} */ d) => d.pathId),
    ['2027-04-11-saturday', '2027-04-12-sunday'],
  );
});

test('a day not on live has no address, and its drivers can’t be told apart, so none are added', async (t) => {
  const { club, client, db } = await setup(t);
  await sendWeekend(client);
  // The club hides Saturday: Sunday's link to it goes, and so do Saturday's drivers.
  db.prepare("UPDATE events SET hidden = 1 WHERE path_id = '2027-04-11-saturday'").run();
  const sun = (await club.get('/events/2027-04-12-sunday')).body;
  assert.equal(sun.event.multiDay.days[0].pathId, null);
  assert.deepEqual(sun.notBack, []);
  const list = (await club.get('/events')).body.events;
  assert.equal(list[0].multiDay.days[0].pathId, null);
});

test('early on day 2, before any entry, every day-1 driver is still on the combined board', async (t) => {
  const { club, client } = await setup(t);
  await sendWeekend(client);
  await client.full(SUN, 9, [], dayEvent(2));
  const sun = (await club.get('/events/2027-04-12-sunday')).body;
  assert.deepEqual(
    sun.notBack.map((/** @type {any} */ p) => p.firstName),
    ['Ann', 'Bob', 'Cat'],
  );
});

test('an RM that doesn’t send previousDayId yet adds nobody, rather than everybody twice', async (t) => {
  const { club, client } = await setup(t);
  await sendWeekend(client);
  // Sunday again, from an older RM: no previousDayId on its entries.
  await client.full(
    SUN,
    8,
    [{ kind: 'participant', rowId: 11, data: day2('Ann', 45000, { combinedMs: 95000 }) }],
    dayEvent(2),
  );
  const sun = (await club.get('/events/2027-04-12-sunday')).body;
  assert.deepEqual(sun.notBack, []);
});

test('multi-day fields are checked: a bad day list is refused, unknown fields are dropped', async (t) => {
  const { client, club } = await setup(t);
  const bad = await client.full(SAT, 1, [], {
    ...dayEvent(1),
    multiDay: { ...multiDay(1), days: [] },
  });
  assert.equal(bad.status, 400);
  const worse = await client.full(SAT, 1, [], {
    ...dayEvent(1),
    multiDay: { ...multiDay(1), days: [{ liveId: 'not-a-uuid', date: '2027-04-11', name: 'x' }] },
  });
  assert.equal(worse.status, 400);
  const beyond = await client.full(SAT, 1, [], {
    ...dayEvent(1),
    multiDay: { ...multiDay(1, [SAT]), dayNumber: 2 },
  });
  assert.equal(beyond.status, 400, 'day 2 of a one-day list');
  const ok = await client.full(
    SUN,
    2,
    [
      {
        kind: 'participant',
        rowId: 1,
        data: day2('Ann', 1, { combinedMs: 1, memberId: 9, dayBestMs: [1, 1], secret: 'x' }),
      },
    ],
    { ...dayEvent(2), multiDay: { ...multiDay(2), extra: 'dropped' } },
  );
  assert.equal(ok.status, 200);
  const sun = (await club.get('/events/2027-04-12-sunday')).body;
  assert.equal('memberId' in sun.participants[0], false);
  assert.equal('secret' in sun.participants[0], false);
  assert.equal('extra' in sun.event.multiDay, false);
});

test('viewers never get RM’s live ids, and reload when the days change', async (t) => {
  const { url, client } = await setup(t);
  await client.full(SAT, 5, [], { ...dayEvent(1), multiDay: multiDay(1, [SAT, null]) });
  const socket = connect(url, {
    transports: ['websocket'],
    extraHeaders: { host: 'nwr.axti.test' },
    reconnection: false,
    forceNew: true,
  });
  t.after(() => socket.close());
  /** @type {any[]} */
  const updates = [];
  socket.on('update', (u) => updates.push(u));
  const joined = await socket.timeout(2000).emitWithAck('join', '2027-04-11-saturday');
  assert.equal(joined.ok, true);
  const waitFor = async (/** @type {number} */ n) => {
    for (let i = 0; i < 100 && updates.length < n; i++) await new Promise((r) => setTimeout(r, 20));
  };

  // Same days, a new session: an ordinary update, without the multi-day fields.
  const sameDays = { ...dayEvent(1), multiDay: multiDay(1, [SAT, null]), currentSession: 2 };
  await client.delta(SAT, [{ id: 6, kind: 'event', rowId: 0, deleted: false, data: sameDays }]);
  await waitFor(1);
  assert.equal(updates[0].full, false);
  assert.equal(updates[0].event.currentSession, 2);
  assert.equal('multiDay' in updates[0].event, false);

  // Sunday is published: Saturday's row names it now, so Saturday's viewers reload.
  await client.delta(SAT, [{ id: 7, kind: 'event', rowId: 0, deleted: false, data: dayEvent(1) }]);
  await waitFor(2);
  assert.equal(updates[1].full, true);
  assert.equal(JSON.stringify(updates).includes(SAT), false);
});
