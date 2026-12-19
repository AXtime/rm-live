// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { reportsRepo } from '../../src/db/repos/reports.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { diskStorage } from '../../src/storage/storage.js';
import { apiClient } from '../helpers/client.js';
import { addClub, driver, rm } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// The club admin page (L8): details, events (hide, resync, delete) and posted reports.

const PASSWORD = 'a long test password';
const CLUB = {
  name: 'Northwest Region SCCA',
  shortName: 'NWR',
  slug: 'nwr',
  website: 'https://nwr.example.org',
  nationalBody: 'SCCA',
  timeZone: 'America/Los_Angeles',
};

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

/** @param {string} url @param {ReturnType<typeof apiClient>} platform @param {string} slug */
async function onClub(url, platform, slug) {
  const res = await platform.post('/auth/handoff', { slug });
  assert.equal(res.status, 200);
  const api = apiClient(url, { host: `${slug}.axti.test` });
  await api.post('/auth/handoff/redeem', { token: new URL(res.body.url).hash.slice(1) });
  return api;
}

/** @param {() => boolean} ok */
async function waitFor(ok) {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
}

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db } = server.running;
  addClub(db, 'oreg');
  const alex = await person(server, 'alex@example.com');
  const reg = await alex.post('/clubs', CLUB);
  assert.equal(reg.status, 201);
  const nwr = /** @type {import('../../src/db/repos/clubs.js').Club} */ (
    clubsRepo(db).getBySlug('nwr')
  );
  const pat = await person(server, 'pat@example.com');
  const patId = /** @type {any} */ (usersRepo(db).getByEmail('pat@example.com')).id;
  membershipsRepo(db).upsert(nwr.id, patId, 'manager');
  server.running.app.locals.directory.refresh();
  return {
    ...server,
    db,
    nwr,
    admin: await onClub(server.url, alex, 'nwr'),
    manager: await onClub(server.url, pat, 'nwr'),
    alex,
    client: rm(server.url, reg.body.key),
    publicSite: apiClient(server.url, { host: 'nwr.axti.test' }),
  };
}

test('an Admin changes the club’s details; Admins are told; it can’t look like another club', async (t) => {
  const { sent, admin, manager, publicSite } = await setup(t);
  assert.equal((await manager.get('/club/details')).body.club.name, CLUB.name);
  const body = { ...CLUB, name: 'Northwest Region', timeZone: 'America/Denver' };
  delete (/** @type {any} */ (body).slug);

  assert.equal((await publicSite.patch('/club/details', body)).status, 401);
  assert.equal((await manager.patch('/club/details', body)).status, 403);
  assert.equal(
    (await admin.patch('/club/details', { ...body, timeZone: 'Mars/Base' })).status,
    400,
  );
  assert.equal((await admin.patch('/club/details', { ...body, name: '' })).status, 400);

  const before = sent.length;
  const changed = await admin.patch('/club/details', body);
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body.club, {
    ...CLUB,
    name: 'Northwest Region',
    timeZone: 'America/Denver',
  });
  const site = await publicSite.get('/site');
  assert.equal(site.body.club.name, 'Northwest Region');
  assert.equal(site.body.club.timeZone, 'America/Denver');
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1)?.text ?? '', /time zone "America\/Los_Angeles" → "America\/Denver"/);

  // The same details again change nothing and send nothing.
  assert.equal((await admin.patch('/club/details', body)).status, 200);
  assert.equal(sent.length, before + 1);

  const lookalike = await admin.patch('/club/details', { ...body, shortName: 'OREG' });
  assert.equal(lookalike.status, 409);
  assert.ok(lookalike.body.error.fields.shortName);

  const history = await admin.get('/club/audit');
  assert.ok(
    history.body.entries.some((/** @type {any} */ e) => e.action === 'club.details_changed'),
  );
});

test('events can be hidden, shown, resynced and deleted by the club', async (t) => {
  const { url, sent, db, admin, manager, client, publicSite } = await setup(t);
  const liveId = randomUUID();
  await client.full(liveId, 5, [{ kind: 'participant', rowId: 1, data: driver('Ann', 45000) }]);
  const listed = await manager.get('/club/events');
  assert.equal(listed.status, 200);
  const [event] = listed.body.events;
  assert.deepEqual(
    { name: event.name, hidden: event.hidden, shown: event.shown, source: event.source },
    { name: 'Season Opener', hidden: false, shown: true, source: 'rm3' },
  );
  const pathId = event.pathId;

  // Hide: gone from the public pages, still on the admin list.
  assert.equal((await manager.patch(`/club/events/${pathId}`, { hidden: 'yes' })).status, 400);
  assert.equal((await publicSite.patch(`/club/events/${pathId}`, { hidden: true })).status, 401);
  assert.equal((await manager.patch(`/club/events/${pathId}`, { hidden: true })).status, 200);
  assert.deepEqual((await publicSite.get('/events')).body.events, []);
  assert.equal((await publicSite.get(`/events/${pathId}`)).status, 404);
  assert.equal((await manager.get('/club/events')).body.events[0].hidden, true);
  assert.equal((await manager.get('/club/events')).body.events[0].shown, false);
  // RM keeps updating a hidden event.
  const update = await client.delta(liveId, [
    { id: 6, kind: 'participant', rowId: 2, deleted: false, data: driver('Bo', 46000) },
  ]);
  assert.equal(update.body.events[0].resync, false);
  assert.equal((await manager.patch(`/club/events/${pathId}`, { hidden: false })).status, 200);
  assert.equal((await publicSite.get(`/events/${pathId}`)).status, 200);

  // Nobody can reach it from another club's address.
  const sam = await person({ url, sent }, 'sam@example.com');
  const samId = /** @type {any} */ (usersRepo(db).getByEmail('sam@example.com')).id;
  membershipsRepo(db).upsert(
    /** @type {any} */ (clubsRepo(db).getBySlug('oreg')).id,
    samId,
    'admin',
  );
  const oregAdmin = await onClub(url, sam, 'oreg');
  assert.equal((await oregAdmin.patch(`/club/events/${pathId}`, { hidden: true })).status, 404);
  assert.equal((await oregAdmin.del(`/club/events/${pathId}`)).status, 404);
  assert.equal((await oregAdmin.get('/club/events')).body.events.length, 0);
  assert.equal((await manager.patch('/club/events/no-such-event', { hidden: true })).status, 404);
  assert.equal((await manager.patch('/club/events/..%2Fx', { hidden: true })).status, 400);

  // Resync: RM's next change is answered with resync until it sends the event whole.
  assert.equal((await manager.post(`/club/events/${pathId}/resync`)).status, 200);
  assert.equal((await manager.get('/club/events')).body.events[0].resyncRequested, true);
  const asked = await client.delta(liveId, [
    { id: 7, kind: 'participant', rowId: 3, deleted: false, data: driver('Cy', 47000) },
  ]);
  assert.equal(asked.body.events[0].resync, true);
  await client.full(liveId, 8, [{ kind: 'participant', rowId: 1, data: driver('Ann', 45000) }]);
  assert.equal((await manager.get('/club/events')).body.events[0].resyncRequested, false);
  const after = await client.delta(liveId, [
    { id: 9, kind: 'participant', rowId: 2, deleted: false, data: driver('Bo', 46000) },
  ]);
  assert.equal(after.body.events[0].resync, false);

  // Delete: Admins only; RM sending it whole again brings it back.
  assert.equal((await manager.del(`/club/events/${pathId}`)).status, 403);
  assert.equal((await admin.del(`/club/events/${pathId}`)).status, 204);
  assert.equal((await publicSite.get(`/events/${pathId}`)).status, 404);
  assert.deepEqual((await admin.get('/club/events')).body.events, []);
  assert.equal((await admin.del(`/club/events/${pathId}`)).status, 404);
  const gone = await client.delta(liveId, [
    { id: 10, kind: 'participant', rowId: 2, deleted: false, data: driver('Bo', 46000) },
  ]);
  assert.equal(gone.body.events[0].resync, true);
  await client.full(liveId, 11, [{ kind: 'participant', rowId: 1, data: driver('Ann', 45000) }]);
  assert.equal((await admin.get('/club/events')).body.events.length, 1);

  const actions = (await admin.get('/club/audit')).body.entries.map(
    (/** @type {any} */ e) => e.action,
  );
  for (const a of ['event.hidden', 'event.shown', 'event.resync', 'event.deleted']) {
    assert.ok(actions.includes(a), a);
  }
});

test('posted reports are listed and deleted from the admin page', async (t) => {
  const { db, dataDir, nwr, admin, manager, publicSite } = await setup(t);
  const storage = diskStorage(path.join(dataDir, 'files'));
  const storageKey = `reports/${nwr.id}/abc123.html.gz`;
  await storage.put(storageKey, Buffer.from('gz'), { contentType: 'text/html' });
  reportsRepo(db).save({
    id: 'Rep0rt1',
    clubId: nwr.id,
    rmEventId: 'ev1',
    name: 'Season Opener',
    season: '2027',
    eventNumber: 1,
    eventDate: '2027-04-11',
    storageKey,
    size: 2,
  });
  const list = await manager.get('/club/reports');
  assert.deepEqual(
    list.body.reports.map((/** @type {any} */ r) => [r.id, r.name, r.eventDate]),
    [['Rep0rt1', 'Season Opener', '2027-04-11']],
  );
  assert.equal((await publicSite.del('/club/reports/Rep0rt1')).status, 401);
  assert.equal((await manager.del('/club/reports/bad!')).status, 400);
  assert.equal((await manager.del('/club/reports/Rep0rt1')).status, 204);
  assert.equal(await storage.get(storageKey), null);
  assert.equal((await publicSite.get('/reports/Rep0rt1')).status, 404);
  assert.equal((await admin.del('/club/reports/Rep0rt1')).status, 404);
});

test('viewers of an event are let go when it is hidden', async (t) => {
  const { url, manager, client } = await setup(t);
  const liveId = randomUUID();
  await client.full(liveId, 5, [{ kind: 'participant', rowId: 1, data: driver('Ann', 45000) }]);
  const [event] = (await manager.get('/club/events')).body.events;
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
  assert.equal((await socket.timeout(2000).emitWithAck('join', event.pathId)).ok, true);

  await manager.patch(`/club/events/${event.pathId}`, { hidden: true });
  await waitFor(() => updates.length === 1);
  assert.equal(updates[0].removed, true);
  // RM keeps updating it; the old viewer hears nothing more.
  await client.delta(liveId, [
    { id: 6, kind: 'participant', rowId: 2, deleted: false, data: driver('Bo', 46000) },
  ]);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(updates.length, 1);
  // Shown again, it can be watched again.
  await manager.patch(`/club/events/${event.pathId}`, { hidden: false });
  assert.equal((await socket.timeout(2000).emitWithAck('join', event.pathId)).ok, true);
});

test('RM deleting an event goes through while a resync waits', async (t) => {
  const { manager, client, publicSite } = await setup(t);
  const liveId = randomUUID();
  await client.full(liveId, 5, [{ kind: 'participant', rowId: 1, data: driver('Ann', 45000) }]);
  const [event] = (await manager.get('/club/events')).body.events;
  await manager.post(`/club/events/${event.pathId}/resync`);
  const res = await client.delta(liveId, [
    { id: 6, kind: 'participant', rowId: 2, deleted: false, data: driver('Bo', 46000) },
    { id: 7, kind: 'event', rowId: 0, deleted: true, data: null },
  ]);
  assert.equal(res.body.events[0].resync, false);
  assert.equal((await publicSite.get(`/events/${event.pathId}`)).status, 404);
  assert.deepEqual((await manager.get('/club/events')).body.events, []);
});

test('an unchanged name or address never blocks another change', async (t) => {
  const { url, sent, db, running } = await setup(t);
  // A brand-name address, approved by the site admin when it was registered.
  const porsche = addClub(db, 'porsche');
  running.app.locals.directory.refresh();
  const kim = await person({ url, sent }, 'kim@example.com');
  membershipsRepo(db).upsert(
    porsche.club.id,
    /** @type {any} */ (usersRepo(db).getByEmail('kim@example.com')).id,
    'admin',
  );
  const admin = await onClub(url, kim, 'porsche');
  const { club } = (await admin.get('/club/details')).body;
  delete club.slug;
  const res = await admin.patch('/club/details', {
    ...club,
    website: 'https://porsche-club.example.org',
    timeZone: 'America/Denver',
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.club.timeZone, 'America/Denver');
});

test('a resync answered by resending the last whole event ends the wait', async (t) => {
  const { manager, client } = await setup(t);
  const liveId = randomUUID();
  const rows = [{ kind: 'participant', rowId: 1, data: driver('Ann', 45000) }];
  await client.full(liveId, 5, rows);
  const [{ pathId }] = (await manager.get('/club/events')).body.events;
  await manager.post(`/club/events/${pathId}/resync`);
  const again = await client.full(liveId, 5, rows);
  assert.equal(again.body.events[0].resync, false);
  assert.equal((await manager.get('/club/events')).body.events[0].resyncRequested, false);
  const next = await client.delta(liveId, [
    { id: 6, kind: 'participant', rowId: 2, deleted: false, data: driver('Bo', 46000) },
  ]);
  assert.equal(next.body.events[0].resync, false);
});

test('a site admin may give a club a name that needs approval; its Admins may not', async (t) => {
  const { url, sent, db, admin } = await setup(t);
  const { club } = (await admin.get('/club/details')).body;
  delete club.slug;
  const brand = { ...club, shortName: 'porsche' };
  assert.equal((await admin.patch('/club/details', brand)).status, 409);
  const boss = await person({ url, sent }, 'boss@example.com');
  usersRepo(db).setSiteAdmin(
    /** @type {any} */ (usersRepo(db).getByEmail('boss@example.com')).id,
    true,
  );
  const onNwr = await onClub(url, boss, 'nwr');
  const res = await onNwr.patch('/club/details', brand);
  assert.equal(res.status, 200);
  assert.equal(res.body.club.shortName, 'porsche');
});
