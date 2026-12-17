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

test('a site admin adds an Admin by email; it counts once that address accepts (L25b)', async (t) => {
  const { url, sent, db, boss, alex, nwr } = await setup(t);
  assert.equal(
    (await alex.post('/admin/clubs/nwr/admins', { email: 'new@example.com' })).status,
    403,
  );
  assert.equal((await boss.post('/admin/clubs/nwr/admins', { email: 'nope' })).status, 400);
  assert.equal(
    (await boss.post('/admin/clubs/nwr/admins', { email: 'max@example.com' })).status,
    409,
  );
  assert.equal(
    (await boss.post('/admin/clubs/nope/admins', { email: 'a@example.com' })).status,
    404,
  );

  const before = sent.length;
  const res = await boss.post('/admin/clubs/nwr/admins', { email: 'New@example.com' });
  assert.equal(res.status, 201);
  assert.equal(res.body.invitation.role, 'admin');
  const mails = sent.slice(before);
  assert.ok(
    mails.some((/** @type {any} */ m) => m.to === 'new@example.com'),
    'invitation sent',
  );
  assert.ok(
    mails.some((/** @type {any} */ m) => m.to === 'alex@example.com'),
    'Admins told',
  );
  // Not an Admin until the link is followed.
  assert.equal(membershipsRepo(db).countAdmins(nwr.club.id), 1);
  const invite = mails.find((/** @type {any} */ m) => m.to === 'new@example.com');
  const token = /#([A-Za-z0-9_-]{43})/.exec(invite.text)?.[1];
  const joined = await apiClient(url, { host: 'nwr.axti.test' }).post(
    '/club/invitations/accept-new',
    { token, name: 'New', password: PASSWORD },
  );
  assert.equal(joined.status, 200);
  assert.equal(membershipsRepo(db).countAdmins(nwr.club.id), 2);

  db.prepare(`UPDATE clubs SET status = 'suspended' WHERE id = ?`).run(nwr.club.id);
  assert.equal(
    (await boss.post('/admin/clubs/nwr/admins', { email: 'b@example.com' })).status,
    409,
  );
});

test('a site admin removes someone; the last Admin only when confirmed (L25b)', async (t) => {
  const { db, boss, alex, nwr, id } = await setup(t);
  const alexId = id('alex@example.com');
  const maxId = id('max@example.com');
  assert.equal((await alex.del(`/admin/clubs/nwr/people/${maxId}`)).status, 403);
  assert.equal((await boss.del('/admin/clubs/nwr/people/999999')).status, 404);
  assert.equal(
    (await boss.del(`/admin/clubs/nwr/people/${maxId}`, { lastAdmin: 'x' })).status,
    400,
  );
  assert.equal((await boss.del(`/admin/clubs/nwr/people/${maxId}`)).status, 204);
  assert.equal(membershipsRepo(db).roleOf(nwr.club.id, maxId), null);
  assert.equal((await boss.del(`/admin/clubs/nwr/people/${alexId}`)).status, 409);
  assert.equal(
    (await boss.del(`/admin/clubs/nwr/people/${alexId}`, { lastAdmin: true })).status,
    204,
  );
  assert.equal(membershipsRepo(db).countAdmins(nwr.club.id), 0);
});

test('a site admin stops a leaked key working (L25b)', async (t) => {
  const { url, boss, alex, nwr } = await setup(t);
  assert.equal((await alex.del('/admin/clubs/nwr/keys/rm3')).status, 403);
  assert.equal((await boss.del('/admin/clubs/nwr/keys/other')).status, 400);
  assert.equal((await boss.del('/admin/clubs/nwr/keys/rm2-legacy')).status, 404);
  assert.equal((await boss.del('/admin/clubs/nwr/keys/rm3')).status, 204);
  const sentWithKey = await apiClient(url).get('/hello', { authorization: `Bearer ${nwr.key}` });
  assert.ok([401, 403, 404].includes(sentWithKey.status));
  assert.deepEqual((await boss.get('/admin/clubs/nwr')).body.keys, []);
});

test('merge preview shows both clubs; duplicates pairs clubs that look the same (L25b)', async (t) => {
  const { db, boss, alex } = await setup(t);
  const twin = addClub(db, 'nwr2');
  // The same short name as nwr's.
  db.prepare('UPDATE clubs SET short_name = ?, short_name_key = ? WHERE id = ?').run(
    'NWR',
    'nwr',
    twin.club.id,
  );
  assert.equal((await alex.get('/admin/club-duplicates')).status, 403);
  const dups = await boss.get('/admin/club-duplicates');
  assert.equal(dups.status, 200);
  const pair = dups.body.pairs.find(
    (/** @type {any} */ p) => [p.a.slug, p.b.slug].sort().join() === 'nwr,nwr2',
  );
  assert.ok(pair, 'the look-alike pair is listed');

  assert.equal((await alex.get('/admin/clubs/nwr2/merge-preview?into=nwr')).status, 403);
  assert.equal((await boss.get('/admin/clubs/nwr2/merge-preview?into=nwr2')).status, 400);
  assert.equal((await boss.get('/admin/clubs/nwr2/merge-preview?into=zzz')).status, 404);
  assert.equal((await boss.get('/admin/clubs/nwr2/merge-preview')).status, 400);
  const preview = await boss.get('/admin/clubs/nwr2/merge-preview?into=nwr');
  assert.equal(preview.status, 200);
  assert.equal(preview.body.from.slug, 'nwr2');
  assert.equal(preview.body.into.slug, 'nwr');
  assert.equal(preview.body.into.people, 2);
  assert.equal(preview.body.from.people, 0);
});

test('a club’s Admins can’t take a brand address or keep moving; a site admin can (L25)', async (t) => {
  const { url, boss } = await setup(t);
  const admin = await onClub(url, 'nwr', 'alex@example.com');
  assert.equal((await admin.put('/club/address', { slug: 'scca' })).status, 409);
  // Five moves, each from the address the club has then.
  let host = 'nwr';
  for (let i = 1; i <= 5; i++) {
    const api = await onClub(url, host, 'alex@example.com');
    const res = await api.put('/club/address', { slug: `nwr-m${i}` });
    assert.equal(res.status, 200, `move ${i}`);
    host = `nwr-m${i}`;
  }
  const api = await onClub(url, host, 'alex@example.com');
  assert.equal((await api.put('/club/address', { slug: 'nwr-m6' })).status, 409);
  // Moving back to one it had is fine; a site admin has no cap and may use a brand name.
  assert.equal((await api.put('/club/address', { slug: 'nwr-m1' })).status, 200);
  assert.equal((await boss.put('/admin/clubs/nwr-m1/address', { slug: 'scca' })).status, 200);
});
