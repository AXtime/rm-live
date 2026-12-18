// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { dayIn } from '../../src/api/live.js';
import { pushRepo } from '../../src/db/repos/push.js';
import { apiClient } from '../helpers/client.js';
import { addClub, driver, EVENT, rm } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// Notifications for followed drivers (A1): registering a browser, following cars, and what the
// notifier sends after RM's batches.

/** A push sender that records what it would send. */
function fakeSender() {
  /** @type {{ to: import('../../src/db/repos/push.js').PushFollower, payload: any, topic?: string }[]} */
  const sent = [];
  /** @type {Set<string>} Endpoints that answer "gone". */
  const gone = new Set();
  return {
    sent,
    gone,
    publicKey: 'BPublicKeyForTests',
    allows: (/** @type {string} */ e) => e.startsWith('https://push.example/'),
    /** @param {any} to @param {any} payload @param {string} [topic] */
    async send(to, payload, topic) {
      if (gone.has(to.endpoint)) return /** @type {const} */ ('gone');
      sent.push({ to, payload, topic });
      return /** @type {const} */ ('sent');
    },
  };
}

/** A browser's push subscription, as PushSubscription.toJSON() gives it. */
function subscription(endpoint = `https://push.example/${randomUUID()}`) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint,
    keys: {
      p256dh: ecdh.getPublicKey().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  };
}

const LIVE_ID = randomUUID();
const PATH = '2027-04-11-season-opener';

/** @param {import('node:test').TestContext} t */
async function setup(t, { sender = fakeSender() } = {}) {
  const server = await startTestServer(t, {}, { pushSender: sender });
  const db = server.running.db;
  const nwr = addClub(db, 'nwr');
  const oreg = addClub(db, 'oreg');
  server.running.app.locals.directory.refresh();
  const client = rm(server.url, nwr.key);
  await client.full(LIVE_ID, 5, [
    { kind: 'participant', rowId: 1, data: { ...driver('Ann', 0), rankClass: 2 } },
    { kind: 'participant', rowId: 2, data: { ...driver('Bob', 0), carNumber: '7' } },
  ]);
  const browser = apiClient(server.url, { host: 'nwr.axti.test' });
  const notifier = server.running.app.locals.notifier;
  return {
    ...server,
    db,
    sender,
    client,
    browser,
    oreg,
    /** Wait until the notifier has sent everything. */
    idle: () => notifier.idle(),
    /** Register a browser; returns its X-Push-Device header. */
    async register(sub = subscription(), api = browser) {
      const res = await api.post('/push/devices', { subscription: sub });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return { 'x-push-device': String(res.body.device) };
    },
    /** @param {Record<string, string>} device @param {string} car */
    follow: (device, car, path = PATH) =>
      browser.put(`/push/follows/${path}/${encodeURIComponent(car)}`, {}, device),
  };
}

/** A finished run for participant `pid`, with the given fields. */
const run = (/** @type {number} */ pid, /** @type {Record<string, unknown>} */ fields = {}) => ({
  participantId: pid,
  runNumber: 1,
  driverRunNumber: 1,
  status: 'F',
  rawMs: 48512,
  cones: 0,
  totalMs: 48512,
  finishedAt: Date.now(),
  ...fields,
});

test('the key and whether notifications are on, on a club’s address only', async (t) => {
  const { browser, url } = await setup(t);
  const res = await browser.get('/push');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { publicKey: 'BPublicKeyForTests' });
  assert.equal((await apiClient(url).get('/push')).status, 404);
});

test('registering checks the subscription', async (t) => {
  const { browser, register, url } = await setup(t);
  const device = await register();
  assert.match(device['x-push-device'], /^\d+\.[\w-]{43}$/);

  for (const bad of [
    {},
    { subscription: { endpoint: 'https://push.example/x' } },
    { subscription: { ...subscription(), keys: { p256dh: 'short', auth: 'x' } } },
    // The right length in characters, the wrong number of bytes (64 and 15).
    {
      subscription: {
        ...subscription(),
        keys: {
          p256dh: randomBytes(64).toString('base64url'),
          auth: randomBytes(15).toString('base64url'),
        },
      },
    },
    { subscription: subscription('not a url') },
    // Not a push service: the server never sends anywhere else.
    { subscription: subscription('https://127.0.0.1/steal') },
  ]) {
    const res = await browser.post('/push/devices', bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal(res.body.error.code, 'validation');
  }
  // Not on the platform.
  assert.ok(device);
  const platform = await apiClient(url).post('/push/devices', { subscription: subscription() });
  assert.equal(platform.status, 404);
});

test('a registered subscription changes only with its own credential', async (t) => {
  const { browser, register, follow, url } = await setup(t);
  const sub = subscription();
  const device = await register(sub);
  await follow(device, '42');

  // Someone else who learned the endpoint can't take it over, here or on another club's address.
  const again = { subscription: { ...sub, keys: subscription().keys } };
  assert.equal((await browser.post('/push/devices', again)).status, 409);
  const other = apiClient(url, { host: 'oreg.axti.test' });
  assert.equal((await other.post('/push/devices', again)).status, 409);
  const stranger = {
    'x-push-device': `${device['x-push-device'].split('.')[0]}.${'A'.repeat(43)}`,
  };
  assert.equal((await browser.post('/push/devices', again, stranger)).status, 403);
  // The old credential still works, and its follows are untouched.
  assert.deepEqual((await browser.get(`/push/follows/${PATH}`, device)).body, { cars: ['42'] });

  // Its owner can renew it: same device, new secret, follows kept.
  const renewed = await browser.post('/push/devices', again, device);
  assert.equal(renewed.status, 201);
  const [id] = String(renewed.body.device).split('.');
  assert.equal(id, device['x-push-device'].split('.')[0]);
  const fresh = { 'x-push-device': String(renewed.body.device) };
  assert.deepEqual((await browser.get(`/push/follows/${PATH}`, fresh)).body, { cars: ['42'] });
  assert.equal((await browser.get(`/push/follows/${PATH}`, device)).status, 403);
});

test('following needs the device’s own secret, on its own club’s address', async (t) => {
  const { browser, register, follow, url, oreg, db } = await setup(t);
  const device = await register();

  const ok = await follow(device, ' 42 ');
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { cars: ['42'] });
  assert.deepEqual((await browser.get(`/push/follows/${PATH}`, device)).body, { cars: ['42'] });

  // No header, a wrong secret, or another device's id: 403.
  const [id] = device['x-push-device'].split('.');
  for (const headers of [
    {},
    { 'x-push-device': `${id}.${randomBytes(32).toString('base64url')}` },
    { 'x-push-device': 'garbage' },
  ]) {
    assert.equal((await follow(headers, '7')).status, 403);
    assert.equal((await browser.get(`/push/follows/${PATH}`, headers)).status, 403);
  }
  // The same device on another club's address: 403 (club isolation).
  const other = apiClient(url, { host: 'oreg.axti.test' });
  assert.equal((await other.get(`/push/follows/${PATH}`, device)).status, 403);
  assert.ok(oreg.club.id);

  // A bad car number or an unknown event.
  assert.equal((await follow(device, '<script>')).status, 400);
  assert.equal((await follow(device, '7', 'no-such-event')).status, 404);

  // Unfollow, then stop altogether.
  const off = await browser.del(`/push/follows/${PATH}/42`, {}, device);
  assert.deepEqual(off.body, { cars: [] });
  await follow(device, '42');
  assert.equal((await browser.del('/push/devices/current', {}, device)).status, 204);
  assert.equal((await follow(device, '42')).status, 403);
  assert.equal(pushRepo(db).countFollows(Number(id)), 0);
});

test('a device follows at most 10 cars at one event', async (t) => {
  const { register, follow } = await setup(t);
  const device = await register();
  for (let n = 1; n <= 10; n++) assert.equal((await follow(device, String(n))).status, 200);
  const res = await follow(device, '11');
  assert.equal(res.status, 409);
  // Following one already followed is fine.
  assert.equal((await follow(device, '10')).status, 200);
});

test('a fresh finish notifies the car’s followers once, and a later cone change follows up', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  const device = await register();
  await follow(device, '42');
  const watcher = await register();
  await follow(watcher, '7');

  await client.delta(LIVE_ID, [
    { id: 6, kind: 'run', rowId: 10, deleted: false, data: run(1) },
    {
      id: 6,
      kind: 'run',
      rowId: 11,
      deleted: false,
      data: run(2, { rawMs: 50000, totalMs: 50000 }),
    },
  ]);
  await idle();
  assert.equal(sender.sent.length, 2);
  const ann = sender.sent.find((s) => s.payload.title.includes('Ann'));
  assert.deepEqual(ann?.payload, {
    title: '#42 SS · Ann Driver',
    body: 'Run 1: 48.512 · 2nd in SS',
    url: `http://nwr.axti.test/e/${PATH}`,
    tag: ann?.payload.tag,
  });

  // A resend of the same run, a whole-event send and a place change: nothing new.
  await client.delta(LIVE_ID, [
    { id: 7, kind: 'run', rowId: 10, deleted: false, data: run(1, { rankOverall: 4 }) },
  ]);
  await client.full(LIVE_ID, 8, [
    { kind: 'participant', rowId: 1, data: { ...driver('Ann', 0), rankClass: 2 } },
    { kind: 'participant', rowId: 2, data: { ...driver('Bob', 0), carNumber: '7' } },
    { kind: 'run', rowId: 10, data: run(1) },
    { kind: 'run', rowId: 11, data: run(2, { rawMs: 50000, totalMs: 50000 }) },
  ]);
  await idle();
  assert.equal(sender.sent.length, 2);

  // A cone added afterwards: one follow-up, with the same tag so it replaces the first.
  await client.delta(LIVE_ID, [
    { id: 9, kind: 'run', rowId: 10, deleted: false, data: run(1, { cones: 1, totalMs: 50512 }) },
  ]);
  await idle();
  assert.equal(sender.sent.length, 3);
  assert.equal(sender.sent[2].payload.body, 'Update: run 1 now 48.512 +1 = 50.512 · 2nd in SS');
  assert.equal(sender.sent[2].payload.tag, ann?.payload.tag);
});

test('a follow-up goes only to devices told about the run', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  const early = await register();
  await follow(early, '42');
  await client.delta(LIVE_ID, [{ id: 6, kind: 'run', rowId: 10, deleted: false, data: run(1) }]);
  await idle();
  assert.equal(sender.sent.length, 1);

  // A second browser follows once the run is no longer fresh: its correction is not news to it.
  const late = await register();
  await follow(late, '42');
  const stale = Date.now() - 6 * 60_000;
  await client.delta(LIVE_ID, [
    {
      id: 7,
      kind: 'run',
      rowId: 10,
      deleted: false,
      data: run(1, { cones: 1, totalMs: 50512, finishedAt: stale }),
    },
  ]);
  await idle();
  assert.equal(sender.sent.length, 2);
  assert.match(sender.sent[1].payload.body, /^Update:/);
  const updated = sender.sent.find((m) => m.payload.body.startsWith('Update'))?.to.deviceId;
  assert.equal(String(updated), early['x-push-device'].split('.')[0]);

  // Its own next run, it does hear about.
  await client.delta(LIVE_ID, [
    { id: 8, kind: 'run', rowId: 15, deleted: false, data: run(1, { driverRunNumber: 2 }) },
  ]);
  await idle();
  assert.equal(sender.sent.length, 4);
});

test('a follow-up never overtakes the message it corrects', async (t) => {
  const sender = fakeSender();
  /** @type {(() => void) | null} */
  let release = null;
  const send = sender.send;
  let first = true;
  sender.send = async (to, payload) => {
    if (first) {
      first = false;
      // The first message is slow to leave.
      await new Promise((r) => {
        release = () => r(undefined);
      });
    }
    return send(to, payload);
  };
  const { client, register, follow, idle } = await setup(t, { sender });
  await follow(await register(), '42');
  await client.delta(LIVE_ID, [{ id: 6, kind: 'run', rowId: 10, deleted: false, data: run(1) }]);
  await client.delta(LIVE_ID, [
    { id: 7, kind: 'run', rowId: 10, deleted: false, data: run(1, { cones: 1, totalMs: 50512 }) },
  ]);
  for (let i = 0; i < 50 && !release; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(sender.sent.length, 0, 'the correction waits for the first message');
  /** @type {any} */ (release)();
  await idle();
  assert.deepEqual(
    sender.sent.map((m) => m.payload.body.split(':')[0]),
    ['Run 1', 'Update'],
  );
});

test('old runs, queued cars and unfollowed cars send nothing', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  await follow(await register(), '42');
  await client.delta(LIVE_ID, [
    // Finished 20 minutes ago (an event that came online late): never sent.
    {
      id: 6,
      kind: 'run',
      rowId: 10,
      deleted: false,
      data: run(1, { finishedAt: Date.now() - 20 * 60_000 }),
    },
    // No finish time at all.
    {
      id: 6,
      kind: 'run',
      rowId: 12,
      deleted: false,
      data: run(1, { runNumber: 3, finishedAt: null }),
    },
    // Still in the queue.
    { id: 6, kind: 'run', rowId: 13, deleted: false, data: run(1, { status: 'Q', rawMs: 0 }) },
    // Car 7 isn't followed.
    { id: 6, kind: 'run', rowId: 11, deleted: false, data: run(2) },
  ]);
  await idle();
  assert.equal(sender.sent.length, 0);
  // A later change to the old run isn't a follow-up either: followers were never told about it.
  await client.delta(LIVE_ID, [
    {
      id: 7,
      kind: 'run',
      rowId: 10,
      deleted: false,
      data: run(1, { cones: 2, finishedAt: Date.now() - 20 * 60_000 }),
    },
  ]);
  await idle();
  assert.equal(sender.sent.length, 0);
});

test('a hidden event sends nothing, and a gone subscription is forgotten', async (t) => {
  const { client, register, follow, sender, idle, db } = await setup(t);
  const device = await register();
  await follow(device, '42');
  const event = db.prepare('SELECT id FROM events WHERE path_id = ?').get(PATH);
  db.prepare('UPDATE events SET hidden = 1 WHERE id = ?').run(event?.id);
  await client.delta(LIVE_ID, [{ id: 6, kind: 'run', rowId: 10, deleted: false, data: run(1) }]);
  await idle();
  assert.equal(sender.sent.length, 0);

  db.prepare('UPDATE events SET hidden = 0 WHERE id = ?').run(event?.id);
  const endpoint = pushRepo(db).device(Number(device['x-push-device'].split('.')[0]))?.endpoint;
  sender.gone.add(String(endpoint));
  await client.delta(LIVE_ID, [{ id: 7, kind: 'run', rowId: 14, deleted: false, data: run(1) }]);
  await idle();
  assert.equal(sender.sent.length, 0);
  assert.equal(pushRepo(db).device(Number(device['x-push-device'].split('.')[0])), null);
});

/** The event with two run groups and what it announced; `id` is RM's change number. */
const announced = (
  /** @type {number} */ id,
  /** @type {any[]} */ announcements,
  date = dayIn(Date.now(), 'America/Los_Angeles'),
) => [
  {
    id,
    kind: 'event',
    rowId: 0,
    deleted: false,
    data: {
      ...EVENT,
      date,
      runGroups: [
        { id: 1, name: 'Red', color: '#c00', label: 'R' },
        { id: 2, name: 'Blue', color: '#00c', label: 'B' },
      ],
      announcements,
    },
  },
];

/** An announcement as RM sends it, made `ago` ms ago. */
const said = (
  /** @type {number} */ id,
  /** @type {string} */ text,
  /** @type {number | null} */ runGroupId = null,
  ago = 1000,
) => {
  const at = Date.now() - ago;
  return { id, text, runGroupId, at, showUntil: at + 30 * 60_000 };
};

test('announcements go once to each follower; a run group’s only to its cars’ followers', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  await client.delta(LIVE_ID, [
    {
      id: 6,
      kind: 'participant',
      rowId: 1,
      deleted: false,
      data: { ...driver('Ann', 0), runGroupId: 1 },
    },
    {
      id: 6,
      kind: 'participant',
      rowId: 2,
      deleted: false,
      data: { ...driver('Bob', 0), carNumber: '7', runGroupId: 2 },
    },
  ]);
  const both = await register();
  await follow(both, '42');
  await follow(both, '7');
  const red = await register();
  await follow(red, '42');
  // A car nobody has entered yet still hears what's for everyone.
  const early = await register();
  await follow(early, '99');
  await register(); // Registered, following nothing.
  const idOf = (/** @type {Record<string, string>} */ d) =>
    Number(d['x-push-device'].split('.')[0]);

  const lunch = said(1, 'Lunch at noon');
  await client.delta(LIVE_ID, announced(7, [lunch]));
  await idle();
  assert.deepEqual(
    sender.sent.map((m) => m.to.deviceId).sort(),
    [both, red, early].map(idOf).sort(),
  );
  assert.deepEqual(sender.sent[0].payload, {
    title: 'Season Opener',
    body: 'Lunch at noon',
    url: `http://nwr.axti.test/e/${PATH}`,
    tag: sender.sent[0].payload.tag,
  });

  // Blue: only the follower of Bob's car. The first one isn't sent again.
  sender.sent.length = 0;
  const grid = said(2, 'Head to grid', 2);
  await client.delta(LIVE_ID, announced(8, [grid, lunch]));
  await idle();
  assert.deepEqual(
    sender.sent.map((m) => [m.to.deviceId, m.payload.body]),
    [[idOf(both), 'Blue: Head to grid']],
  );
  const { topic } = sender.sent[0];

  // Removing one, or sending the same again, is no news. A reused id with another time is.
  sender.sent.length = 0;
  await client.delta(LIVE_ID, announced(9, [lunch]));
  await client.delta(LIVE_ID, announced(10, [grid, lunch]));
  await idle();
  assert.equal(sender.sent.length, 0);
  await client.delta(LIVE_ID, announced(11, [said(2, 'Course is cold', null, 0), lunch]));
  await idle();
  assert.equal(sender.sent.length, 3);
  // Its own topic, so it can't replace the first one while that's undelivered.
  assert.match(String(sender.sent[0].topic), /^[\w-]{1,32}$/);
  assert.notEqual(sender.sent[0].topic, topic);
});

test('old announcements, ones from before the follow and a flood of them aren’t sent', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  await follow(await register(), '42');
  await client.delta(LIVE_ID, announced(6, [said(1, 'This morning', null, 20 * 60_000)]));
  await idle();
  assert.equal(sender.sent.length, 0);

  const now = said(2, 'Now');
  await client.delta(LIVE_ID, announced(7, [now]));
  await idle();
  assert.equal(sender.sent.length, 1);
  // Someone who follows now has it on the page in front of them.
  await follow(await register(), '42');
  await client.delta(LIVE_ID, announced(8, [now]));
  await idle();
  assert.equal(sender.sent.length, 1);

  // A burst, oldest first up to the limit (one was already sent); deleting them sends no more.
  sender.sent.length = 0;
  const flood = Array.from({ length: 12 }, (_, i) => said(20 - i, `Oops ${12 - i}`, null, i));
  await client.delta(LIVE_ID, announced(9, flood));
  await idle();
  const to = sender.sent[0].to.deviceId;
  assert.deepEqual(
    sender.sent.filter((m) => m.to.deviceId === to).map((m) => m.payload.body),
    ['Oops 1', 'Oops 2', 'Oops 3', 'Oops 4'],
  );
  sender.sent.length = 0;
  await client.delta(LIVE_ID, announced(10, flood.slice(0, 7)));
  await idle();
  assert.equal(sender.sent.length, 0);
});

test('a burst for one run group doesn’t use up another’s notifications', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  await client.delta(LIVE_ID, [
    {
      id: 6,
      kind: 'participant',
      rowId: 1,
      deleted: false,
      data: { ...driver('Ann', 0), runGroupId: 1 },
    },
  ]);
  await follow(await register(), '42');
  const blue = Array.from({ length: 6 }, (_, i) => said(10 - i, 'To grid', 2, 100 + i));
  await client.delta(LIVE_ID, announced(7, [said(11, 'Lightning: event stopped'), ...blue]));
  await idle();
  assert.deepEqual(
    sender.sent.map((m) => m.payload.body),
    ['Lightning: event stopped'],
  );
});

test('only on the event’s day, as its page shows them', async (t) => {
  const { client, register, follow, sender, idle } = await setup(t);
  await follow(await register(), '42');
  await client.delta(LIVE_ID, announced(6, [said(1, 'Gates open at 7')], EVENT.date));
  await idle();
  assert.equal(sender.sent.length, 0);
});

test('following another car doesn’t lose an announcement still on its way', async (t) => {
  const sender = fakeSender();
  const send = sender.send;
  /** @type {Promise<void>} */
  let busy = Promise.resolve();
  sender.send = async (to, payload, topic) => {
    await busy;
    return send(to, payload, topic);
  };
  const { client, register, follow, idle } = await setup(t, { sender });
  const device = await register();
  await follow(device, '42');
  // The run's notification is slow to leave, so the announcement waits its turn.
  let release = () => {};
  busy = new Promise((r) => {
    release = () => r();
  });
  await client.delta(LIVE_ID, [{ id: 6, kind: 'run', rowId: 10, deleted: false, data: run(1) }]);
  await new Promise((r) => setTimeout(r, 20));
  await client.delta(LIVE_ID, announced(7, [said(1, 'Course is cold')]));
  await follow(device, '7');
  release();
  await idle();
  assert.deepEqual(
    sender.sent.map((m) => m.payload.body),
    ['Run 1: 48.512 · 2nd in SS', 'Course is cold'],
  );
});

test('a hidden event’s announcements aren’t sent', async (t) => {
  const { client, register, follow, sender, idle, db } = await setup(t);
  await follow(await register(), '42');
  db.prepare('UPDATE events SET hidden = 1 WHERE path_id = ?').run(PATH);
  await client.delta(LIVE_ID, announced(6, [said(1, 'Lunch')]));
  await idle();
  assert.equal(sender.sent.length, 0);
});

test('follows and sent runs go a week after the event; idle devices after 30 days', async (t) => {
  const { register, follow, db } = await setup(t);
  // The event is dated 2027-04-11; the browser follows the next day.
  const realClock = db.clock;
  t.after(() => {
    db.clock = realClock;
  });
  db.clock = () => Date.parse('2027-04-12T12:00:00Z');
  const device = await register();
  await follow(device, '42');
  const id = Number(device['x-push-device'].split('.')[0]);
  assert.deepEqual(pushRepo(db).purge(), { follows: 0, devices: 0 });
  db.clock = () => Date.parse('2027-04-19T12:00:00Z');
  assert.deepEqual(pushRepo(db).purge(), { follows: 1, devices: 0 });
  assert.notEqual(pushRepo(db).device(id), null);
  db.clock = () => Date.parse('2027-06-01T12:00:00Z');
  assert.deepEqual(pushRepo(db).purge(), { follows: 0, devices: 1 });
  assert.equal(pushRepo(db).device(id), null);
});
