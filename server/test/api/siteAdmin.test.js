// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { auditRepo } from '../../src/db/repos/audit.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { fileRemovalsRepo } from '../../src/db/repos/fileRemovals.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { nightlyRunsRepo } from '../../src/db/repos/nightlyRuns.js';
import { oldBackupsRepo } from '../../src/db/repos/oldBackups.js';
import { reportsRepo } from '../../src/db/repos/reports.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { removePendingFiles } from '../../src/storage/removals.js';
import { apiClient } from '../helpers/client.js';
import { addClub, EVENT, rm } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// Site admin (L9): clubs (suspend, merge, delete), accounts, the whole history and news to every
// club's Admins with a link to stop it.

const PASSWORD = 'a long test password';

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
  const pat = await person(server, 'pat@example.com');
  const nwr = addClub(db, 'nwr');
  const dup = addClub(db, 'nwrdup');
  const id = (/** @type {string} */ email) => /** @type {any} */ (users.getByEmail(email)).id;
  membershipsRepo(db).upsert(nwr.club.id, id('alex@example.com'), 'admin');
  membershipsRepo(db).upsert(dup.club.id, id('pat@example.com'), 'admin');
  membershipsRepo(db).upsert(dup.club.id, id('alex@example.com'), 'manager');
  server.running.app.locals.directory.refresh();
  return { ...server, db, boss, alex, pat, nwr, dup, id };
}

test('site admins list clubs and suspend or reactivate one; others cannot', async (t) => {
  const { url, sent, boss, alex, nwr } = await setup(t);
  await rm(url, nwr.key).full(randomUUID(), 1);

  assert.equal((await apiClient(url).get('/admin/clubs')).status, 401);
  assert.equal((await alex.get('/admin/clubs')).status, 403);
  const listed = await boss.get('/admin/clubs');
  assert.equal(listed.status, 200);
  const row = listed.body.clubs.find((/** @type {any} */ c) => c.slug === 'nwr');
  assert.equal(row.rmVersion, '3.0.0');
  assert.equal(row.events, 1);
  assert.equal(row.people, 1);

  assert.equal((await alex.patch('/admin/clubs/nwr', { status: 'suspended' })).status, 403);
  assert.equal((await boss.patch('/admin/clubs/nwr', { status: 'gone' })).status, 400);
  assert.equal((await boss.patch('/admin/clubs/nope', { status: 'suspended' })).status, 404);
  const before = sent.length;
  const suspended = await boss.patch('/admin/clubs/nwr', { status: 'suspended' });
  assert.equal(suspended.status, 200);
  assert.equal(suspended.body.club.status, 'suspended');
  assert.equal(sent.length, before + 1);
  assert.equal(sent.at(-1)?.to, 'alex@example.com');
  assert.equal((await apiClient(url, { host: 'nwr.axti.test' }).get('/site')).status, 404);
  assert.equal((await rm(url, nwr.key).full(randomUUID(), 2)).status, 403);

  assert.equal((await boss.patch('/admin/clubs/nwr', { status: 'active' })).status, 200);
  assert.equal((await apiClient(url, { host: 'nwr.axti.test' }).get('/site')).status, 200);
});

test('merging folds a duplicate club into the other; the kept club wins duplicates', async (t) => {
  const { url, db, boss, alex, nwr, dup, id } = await setup(t);
  const shared = await rm(url, nwr.key).full(randomUUID(), 1);
  assert.equal(shared.status, 200);
  await rm(url, dup.key).full(randomUUID(), 1); // the same event, sent to both
  await rm(url, dup.key).full(randomUUID(), 1, [], { ...EVENT, name: 'Points 2' });
  // Standings: both clubs have 2027 (the kept club's stays); only the duplicate has 2026.
  /** @param {string} key @param {number} year @param {string} name */
  const standings = (key, year, name) =>
    apiClient(url).post(
      '/standings',
      {
        protocol: 1,
        epoch: randomUUID(),
        seq: 1,
        year,
        season: { name },
        events: [],
        boards: { class: [], pax: [] },
      },
      { authorization: `Bearer ${key}` },
    );
  assert.equal((await standings(nwr.key, 2027, 'Kept 2027')).status, 200);
  assert.equal((await standings(dup.key, 2027, 'Dup 2027')).status, 200);
  assert.equal((await standings(dup.key, 2026, 'Dup 2026')).status, 200);

  assert.equal(
    (await alex.post('/admin/clubs/nwrdup/merge', { into: 'nwr', confirm: 'nwrdup' })).status,
    403,
  );
  assert.equal(
    (await boss.post('/admin/clubs/nwrdup/merge', { into: 'nwr', confirm: 'nwr' })).status,
    400,
  );
  assert.equal(
    (await boss.post('/admin/clubs/nwrdup/merge', { into: 'nwrdup', confirm: 'nwrdup' })).status,
    400,
  );
  assert.equal(
    (await boss.post('/admin/clubs/nwrdup/merge', { into: 'zzz', confirm: 'nwrdup' })).status,
    404,
  );

  const merged = await boss.post('/admin/clubs/nwrdup/merge', { into: 'nwr', confirm: 'nwrdup' });
  assert.equal(merged.status, 200);
  assert.deepEqual(merged.body, { people: 2, events: 1, reports: 0, backups: 0, dropped: 1 });

  const clubs = clubsRepo(db);
  assert.equal(clubs.getBySlug('nwrdup'), null);
  const m = membershipsRepo(db);
  assert.equal(m.roleOf(nwr.club.id, id('pat@example.com')), 'admin');
  assert.equal(m.roleOf(nwr.club.id, id('alex@example.com')), 'admin'); // higher role kept
  const events = await apiClient(url, { host: 'nwr.axti.test' }).get('/events');
  assert.deepEqual(events.body.events.map((/** @type {any} */ e) => e.name).sort(), [
    'Points 2',
    'Season Opener',
  ]);
  // The merged club's address stays taken; its key went with it (the kept club had its own).
  assert.equal((await boss.get('/clubs/slug-check?slug=nwrdup')).body.available, false);
  assert.equal((await rm(url, dup.key).full(randomUUID(), 3)).status, 401);
  const seasons = (await apiClient(url, { host: 'nwr.axti.test' }).get('/standings')).body.seasons;
  assert.deepEqual(
    seasons.map((/** @type {any} */ x) => [x.year, x.name]),
    [
      [2027, 'Kept 2027'],
      [2026, 'Dup 2026'],
    ],
  );
  const history = auditRepo(db).listForClub(nwr.club.id);
  assert.equal(history[0].action, 'club.merged');
});

test('a club is deleted only when suspended and its address typed', async (t) => {
  const { url, db, boss, alex, nwr } = await setup(t);
  await rm(url, nwr.key).full(randomUUID(), 1);
  assert.equal((await alex.del('/admin/clubs/nwr', { confirm: 'nwr' })).status, 403);
  assert.equal((await boss.del('/admin/clubs/nwr', { confirm: 'nwr' })).status, 409);
  await boss.patch('/admin/clubs/nwr', { status: 'suspended' });
  assert.equal((await boss.del('/admin/clubs/nwr', { confirm: 'x' })).status, 400);
  assert.equal((await boss.del('/admin/clubs/nwr', { confirm: 'nwr' })).status, 204);
  assert.equal(clubsRepo(db).getBySlug('nwr'), null);
  assert.equal(auditRepo(db).listAll()[0].action, 'club.deleted');
});

test('site admins disable accounts and make site admins, never their own', async (t) => {
  const { url, boss, alex, id } = await setup(t);
  const listed = await boss.get('/admin/users');
  assert.equal(listed.status, 200);
  const a = listed.body.users.find((/** @type {any} */ u) => u.email === 'alex@example.com');
  assert.deepEqual(a.clubs, [
    { slug: 'nwr', role: 'admin' },
    { slug: 'nwrdup', role: 'manager' },
  ]);
  assert.equal((await alex.get('/admin/users')).status, 403);

  const alexId = id('alex@example.com');
  assert.equal((await alex.patch(`/admin/users/${alexId}`, { disabled: true })).status, 403);
  assert.equal((await boss.patch(`/admin/users/${alexId}`, {})).status, 400);
  assert.equal((await boss.patch(`/admin/users/${alexId}`, { disabled: 'yes' })).status, 400);
  assert.equal((await boss.patch('/admin/users/99999', { disabled: true })).status, 404);
  assert.equal(
    (await boss.patch(`/admin/users/${id('boss@example.com')}`, { siteAdmin: false })).status,
    403,
  );

  const off = await boss.patch(`/admin/users/${alexId}`, { disabled: true });
  assert.equal(off.status, 200);
  assert.equal(off.body.user.disabled, true);
  assert.equal((await alex.get('/auth/me')).body.user, null);
  const login = await apiClient(url).post('/auth/login', {
    email: 'alex@example.com',
    password: PASSWORD,
  });
  assert.notEqual(login.status, 200);

  const made = await boss.patch(`/admin/users/${id('pat@example.com')}`, { siteAdmin: true });
  assert.equal(made.body.user.isSiteAdmin, true);
  const history = await boss.get('/admin/audit');
  assert.deepEqual(
    history.body.entries.slice(0, 2).map((/** @type {any} */ e) => e.action),
    ['user.site_admin', 'user.disabled'],
  );
  assert.equal(history.body.entries[0].detail.email, 'pat@example.com');
  assert.equal((await boss.get('/admin/audit?before=x')).status, 400);
});

test('only a confirmed, enabled account can be made a site admin (L17)', async (t) => {
  const { db, boss, alex, id } = await setup(t);
  const users = usersRepo(db);
  const waiting = users.insert({ email: 'new@example.com', name: 'New', passwordHash: 'x' });
  const res = await boss.patch(`/admin/users/${waiting.id}`, { siteAdmin: true });
  assert.equal(res.status, 409);
  assert.equal(users.getById(waiting.id)?.isSiteAdmin, false);

  // An old-site account that hasn't been taken back has no confirmed address either.
  db.prepare('UPDATE users SET legacy_id = ? WHERE id = ?').run('old-1', waiting.id);
  assert.equal((await boss.patch(`/admin/users/${waiting.id}`, { siteAdmin: true })).status, 409);

  const alexId = id('alex@example.com');
  assert.equal(
    (await boss.patch(`/admin/users/${alexId}`, { disabled: true, siteAdmin: true })).status,
    409,
  );
  assert.equal(users.getById(alexId)?.disabled, false, 'nothing changed');
  assert.equal((await alex.patch(`/admin/users/${alexId}`, { siteAdmin: true })).status, 403);
});

test('announcements reach every club’s Admins once, each with a link that stops them', async (t) => {
  const { url, sent, boss, alex } = await setup(t);
  const body = { subject: 'RM 3 is out', text: 'Get it from the usual place.' };
  assert.equal((await alex.post('/admin/announcements', body)).status, 403);
  assert.equal((await boss.post('/admin/announcements', { ...body, subject: ' ' })).status, 400);

  const before = sent.length;
  const res = await boss.post('/admin/announcements', body);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { recipients: 2, sent: 2 });
  const mails = sent.slice(before);
  assert.deepEqual(mails.map((m) => m.to).sort(), ['alex@example.com', 'pat@example.com']);
  assert.match(mails[0].text, /Get it from the usual place\./);

  // The token is after a #, so it never reaches a server log.
  const link = mails.find((m) => m.to === 'alex@example.com')?.text ?? '';
  const token = /\/unsubscribe#([A-Za-z0-9_-]{43})/.exec(link)?.[1];
  assert.ok(token);
  const anyone = apiClient(url);
  assert.equal((await anyone.post('/unsubscribe', { token: 'short' })).status, 400);
  assert.equal((await anyone.post('/unsubscribe', { token: 'x'.repeat(43) })).status, 404);
  assert.equal((await anyone.post('/unsubscribe', { token })).status, 200);

  const again = await boss.post('/admin/announcements', body);
  assert.deepEqual(again.body, { recipients: 1, sent: 1 });
  assert.equal(sent.at(-1)?.to, 'pat@example.com');
  // Pressing the link again is harmless.
  assert.equal((await anyone.post('/unsubscribe', { token })).status, 200);
});

test('a suspended club’s viewers are let go', async (t) => {
  const { url, boss } = await setup(t);
  const socket = connect(url, {
    transports: ['websocket'],
    extraHeaders: { host: 'nwr.axti.test' },
    reconnection: false,
    forceNew: true,
  });
  t.after(() => socket.close());
  await new Promise((resolve) => socket.on('connect', () => resolve(null)));
  const gone = new Promise((resolve) => socket.on('disconnect', (reason) => resolve(reason)));
  await boss.patch('/admin/clubs/nwr', { status: 'suspended' });
  assert.equal(await gone, 'io server disconnect');
});

test('a file storage would not remove stays queued and is removed later', async (t) => {
  const { db, boss, nwr, running } = await setup(t);
  const storage = running.app.locals.storage;
  await storage.put('reports/test.html.gz', Buffer.from('x'), { contentType: 'application/gzip' });
  reportsRepo(db).save({
    id: 'report0001',
    clubId: nwr.club.id,
    rmEventId: 'e1',
    name: 'Event 1',
    season: '2027',
    eventNumber: 1,
    eventDate: '2027-04-11',
    storageKey: 'reports/test.html.gz',
    size: 1,
  });
  // An old backup it claimed with a file name it already had: on no backup row, still its file.
  oldBackupsRepo(db).insert({
    id: 'oldbk0001',
    keyHash: 'f'.repeat(64),
    oldClubId: 'a'.repeat(24),
    clubName: 'Test',
    label: 'season',
    fileName: 'axtime-backup_season_20270411-1200.zip',
    size: 1,
    sha256: 'e'.repeat(64),
    storageKey: 'old-backups/test.zip.rmlb',
    madeAt: 0,
  });
  oldBackupsRepo(db).markClaimed('oldbk0001', nwr.club.id);
  await boss.patch('/admin/clubs/nwr', { status: 'suspended' });
  const remove = storage.remove;
  storage.remove = async () => {
    throw new Error('storage is down');
  };
  t.after(() => {
    storage.remove = remove;
  });
  assert.equal((await boss.del('/admin/clubs/nwr', { confirm: 'nwr' })).status, 204);
  assert.deepEqual(fileRemovalsRepo(db).pending(10).sort(), [
    'old-backups/test.zip.rmlb',
    'reports/test.html.gz',
  ]);
  assert.notEqual(await storage.get('reports/test.html.gz'), null);

  storage.remove = remove;
  const log = { warn() {} };
  assert.deepEqual(await removePendingFiles({ db, storage, log: /** @type {any} */ (log) }), {
    removed: 2,
    failed: 0,
  });
  assert.deepEqual(fileRemovalsRepo(db).pending(10), []);
  assert.equal(await storage.get('reports/test.html.gz'), null);
});

test('the Overview shows what needs a site admin, the counts and the server (L23)', async (t) => {
  const { db, boss, alex, dup } = await setup(t);
  assert.equal((await alex.get('/admin/overview')).status, 403);

  // nwrdup loses its only Admin; an imported club waits to be claimed.
  db.prepare('DELETE FROM memberships WHERE club_id = ? AND role = ?').run(dup.club.id, 'admin');
  const old = addClub(db, 'oldclub');
  db.prepare(`UPDATE clubs SET status = 'pending', unclaimed = 1 WHERE id = ?`).run(old.club.id);
  nightlyRunsRepo(db).add({
    startedAt: 1000,
    finishedAt: 2000,
    copyKey: 'db/x.enc',
    copyBytes: 42,
    problems: [],
  });
  nightlyRunsRepo(db).add({
    startedAt: 3000,
    finishedAt: 4000,
    copyKey: null,
    copyBytes: null,
    problems: ['The nightly database copy failed: boom'],
  });

  const res = await boss.get('/admin/overview');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  const o = res.body;
  assert.deepEqual(o.todo.clubsWithoutAdmin, [{ slug: 'nwrdup', name: dup.club.name }]);
  // A club whose only Admin is disabled has nobody to run it either.
  db.prepare('UPDATE users SET disabled = 1 WHERE email = ?').run('alex@example.com');
  const again = (await boss.get('/admin/overview')).body;
  assert.deepEqual(again.todo.clubsWithoutAdmin.map((/** @type {any} */ c) => c.slug).sort(), [
    'nwr',
    'nwrdup',
  ]);
  assert.equal(o.todo.approvals, 0);
  assert.deepEqual(o.clubs, { active: 2, pending: 0, unclaimed: 1, suspended: 0 });
  assert.equal(o.accounts.total, 3);
  assert.equal(o.accounts.siteAdmins, 1);
  assert.equal(o.server.schemaVersion > 0, true);
  assert.equal(o.server.dbBytes > 0, true);
  assert.equal(typeof o.server.diskFreeBytes, 'number');
  assert.equal(o.server.storage, 'disk');
  assert.equal(o.server.nightly, false);
  assert.deepEqual(o.server.lastNightly.problems, ['The nightly database copy failed: boom']);
  assert.equal(o.server.lastCopy.copyBytes, 42);
});
