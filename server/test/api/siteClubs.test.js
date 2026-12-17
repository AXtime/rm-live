// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditRepo } from '../../src/db/repos/audit.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { apiClient } from '../helpers/client.js';
import { addClub } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// One club on the site admin's Clubs tab (L25): its page, a new web address (also for the club's
// own Admins), old addresses that redirect, the old-results switch and deleting an unclaimed club.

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

/**
 * A signed-in client on a club's host, logged in there with the same email and password.
 * @param {string} url @param {string} slug @param {string} email
 */
async function onClub(url, slug, email) {
  const api = apiClient(url, { host: `${slug}.axti.test` });
  const res = await api.post('/auth/login', { email, password: PASSWORD });
  assert.equal(res.status, 200);
  return api;
}

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db } = server.running;
  const users = usersRepo(db);
  const boss = await person(server, 'boss@example.com');
  const id = (/** @type {string} */ email) => /** @type {any} */ (users.getByEmail(email)).id;
  users.setSiteAdmin(id('boss@example.com'), true);
  const alex = await person(server, 'alex@example.com');
  await person(server, 'max@example.com');
  const nwr = addClub(db, 'nwr');
  addClub(db, 'other');
  membershipsRepo(db).upsert(nwr.club.id, id('alex@example.com'), 'admin');
  membershipsRepo(db).upsert(nwr.club.id, id('max@example.com'), 'manager');
  server.running.app.locals.directory.refresh();
  return { ...server, db, boss, alex, nwr, id };
}

test('a site admin sees one club: people, keys, storage, history; others cannot', async (t) => {
  const { url, boss, alex } = await setup(t);
  assert.equal((await apiClient(url).get('/admin/clubs/nwr')).status, 401);
  assert.equal((await alex.get('/admin/clubs/nwr')).status, 403);
  assert.equal((await boss.get('/admin/clubs/nope')).status, 404);
  assert.equal((await boss.get('/admin/clubs/NO_')).status, 400);
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).get('/admin/clubs/nwr')).status,
    401,
  );

  const res = await boss.get('/admin/clubs/nwr');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body.club.slug, 'nwr');
  assert.deepEqual(
    res.body.people.map((/** @type {any} */ p) => [p.email, p.role]),
    [
      ['alex@example.com', 'admin'],
      ['max@example.com', 'manager'],
    ],
  );
  assert.equal(res.body.keys.length, 1);
  assert.equal(res.body.keys[0].kind, 'rm3');
  assert.equal(JSON.stringify(res.body.keys).includes('hash'), false);
  assert.equal(res.body.events, 0);
  assert.equal(res.body.backupBytes, 0);
  assert.deepEqual(res.body.oldSlugs, []);
  assert.equal(res.body.oldSite, false);
  assert.match(res.body.adminUrl, /^http:\/\/nwr\.axti\.test.*\/admin$/);
});

test('a site admin moves a club to a new address; the old one redirects and stays the club’s', async (t) => {
  const { url, sent, db, boss, alex, nwr } = await setup(t);
  assert.equal((await alex.put('/admin/clubs/nwr/address', { slug: 'nwr-solo' })).status, 403);
  assert.equal(
    (await apiClient(url).put('/admin/clubs/nwr/address', { slug: 'nwr-solo' })).status,
    401,
  );
  assert.equal((await boss.put('/admin/clubs/nwr/address', { slug: 'a' })).status, 400);
  assert.equal((await boss.put('/admin/clubs/nwr/address', { slug: 'nwr' })).status, 400);
  assert.equal((await boss.put('/admin/clubs/nwr/address', { slug: 'other' })).status, 409);
  assert.equal((await boss.put('/admin/clubs/nwr/address', { slug: 'admin' })).status, 409);
  assert.equal((await boss.put('/admin/clubs/nope/address', { slug: 'fresh' })).status, 404);

  const before = sent.length;
  const res = await boss.put('/admin/clubs/nwr/address', { slug: 'NWR-Solo' });
  assert.equal(res.status, 200);
  assert.equal(res.body.club.slug, 'nwr-solo');
  assert.ok(
    sent.slice(before).some((/** @type {any} */ m) => m.to === 'alex@example.com'),
    'the club’s Admins are told',
  );
  const entry = auditRepo(db)
    .listForClub(nwr.club.id)
    .find((e) => e.action === 'club.address_changed');
  assert.deepEqual(entry?.detail, { from: 'nwr', to: 'nwr-solo' });

  // The new address serves the club; the old one sends reads there, path and query kept.
  assert.equal((await apiClient(url, { host: 'nwr-solo.axti.test' }).get('/site')).status, 200);
  const old = await apiClient(url, { host: 'nwr.axti.test' }).get('/site?x=1');
  assert.equal(old.status, 302);
  assert.match(
    String(old.headers.location),
    /^http:\/\/nwr-solo\.axti\.test.*\/api\/v1\/site\?x=1$/,
  );
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).put('/club/address', { slug: 'x-y-z' }))
      .status,
    404,
  );

  // Nobody else can take the old address, but the club may move back to it.
  assert.equal((await boss.put('/admin/clubs/other/address', { slug: 'nwr' })).status, 409);
  assert.equal(clubsRepo(db).slugTaken('nwr'), true);
  const back = await boss.put('/admin/clubs/nwr-solo/address', { slug: 'nwr' });
  assert.equal(back.status, 200);
  assert.equal((await apiClient(url, { host: 'nwr.axti.test' }).get('/site')).status, 200);
  assert.equal((await apiClient(url, { host: 'nwr-solo.axti.test' }).get('/site')).status, 302);
  assert.deepEqual((await boss.get('/admin/clubs/nwr')).body.oldSlugs, ['nwr-solo']);
});

test('a club’s own Admins can move it; Managers cannot', async (t) => {
  const { url } = await setup(t);
  const manager = await onClub(url, 'nwr', 'max@example.com');
  assert.equal((await manager.put('/club/address', { slug: 'nwr-two' })).status, 403);
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).put('/club/address', { slug: 'nwr-two' }))
      .status,
    401,
  );
  const admin = await onClub(url, 'nwr', 'alex@example.com');
  assert.equal((await admin.put('/club/address', { slug: '-bad-' })).status, 400);
  assert.equal((await admin.put('/club/address', { slug: 'other' })).status, 409);
  const res = await admin.put('/club/address', { slug: 'nwr-two' });
  assert.equal(res.status, 200);
  assert.equal(res.body.club.slug, 'nwr-two');
  assert.match(res.body.url, /^http:\/\/nwr-two\.axti\.test.*\/admin$/);
});

test('a site admin shows or hides a claimed club’s old results, not an unclaimed one’s', async (t) => {
  const { db, boss, alex, nwr } = await setup(t);
  assert.equal((await alex.patch('/admin/clubs/nwr/old-results', { shown: true })).status, 403);
  assert.equal((await boss.patch('/admin/clubs/nwr/old-results', { shown: 'yes' })).status, 400);
  const shown = await boss.patch('/admin/clubs/nwr/old-results', { shown: true });
  assert.equal(shown.status, 200);
  assert.equal(clubsRepo(db).getById(nwr.club.id)?.oldResultsShown, true);
  assert.equal((await boss.patch('/admin/clubs/nwr/old-results', { shown: false })).status, 200);
  assert.equal(clubsRepo(db).getById(nwr.club.id)?.oldResultsShown, false);

  db.prepare(`UPDATE clubs SET status = 'pending', unclaimed = 1 WHERE id = ?`).run(nwr.club.id);
  assert.equal((await boss.patch('/admin/clubs/nwr/old-results', { shown: true })).status, 409);
  // Whoever claims it chooses its address, so it isn't moved before then.
  assert.equal((await boss.put('/admin/clubs/nwr/address', { slug: 'nwr-new' })).status, 409);
});

test('an unclaimed club from the old site can be deleted without suspending it first', async (t) => {
  const { db, boss } = await setup(t);
  const old = addClub(db, 'oldclub');
  db.prepare(`UPDATE clubs SET status = 'pending', unclaimed = 1 WHERE id = ?`).run(old.club.id);
  assert.equal((await boss.del('/admin/clubs/oldclub', { confirm: 'oldclub' })).status, 204);
  assert.equal(clubsRepo(db).getBySlug('oldclub'), null);
  // A club in use still has to be suspended first.
  assert.equal((await boss.del('/admin/clubs/other', { confirm: 'other' })).status, 409);
});
