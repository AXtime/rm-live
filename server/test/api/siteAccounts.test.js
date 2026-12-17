// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditRepo, DELETED } from '../../src/db/repos/audit.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { apiClient } from '../helpers/client.js';
import { addClub } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// One account on the site admin's Accounts tab (L24): its page, a reset link or a verification
// email to its own address, signing it out, a new address, and deleting it.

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
  const id = (/** @type {string} */ email) => /** @type {any} */ (users.getByEmail(email)).id;
  users.setSiteAdmin(id('boss@example.com'), true);
  const alex = await person(server, 'alex@example.com');
  const nwr = addClub(db, 'nwr');
  membershipsRepo(db).upsert(nwr.club.id, id('alex@example.com'), 'admin');
  server.running.app.locals.directory.refresh();
  return { ...server, db, users, boss, alex, nwr, id };
}

test('a site admin sees one account: clubs, sign-ins, history; others cannot', async (t) => {
  const { url, boss, alex, id } = await setup(t);
  const alexId = id('alex@example.com');

  assert.equal((await apiClient(url).get(`/admin/users/${alexId}`)).status, 401);
  assert.equal((await alex.get(`/admin/users/${alexId}`)).status, 403);
  assert.equal((await boss.get('/admin/users/999999')).status, 404);
  assert.equal((await boss.get('/admin/users/abc')).status, 400);

  const res = await boss.get(`/admin/users/${alexId}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body.user.email, 'alex@example.com');
  assert.equal(res.body.user.oldSite, false);
  assert.deepEqual(
    res.body.user.clubs.map((/** @type {any} */ c) => c.slug),
    ['nwr'],
  );
  assert.equal(res.body.sessions.count, 1);
  assert.equal(typeof res.body.sessions.lastSeenAt, 'number');
  assert.deepEqual(res.body.soleAdminOf, [{ slug: 'nwr', name: res.body.soleAdminOf[0].name }]);
  assert.ok(Array.isArray(res.body.history));
  assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
});

test('a reset link and a verification email go to the account’s own address', async (t) => {
  const { url, sent, users, boss, alex, id } = await setup(t);
  const alexId = id('alex@example.com');

  assert.equal((await alex.post(`/admin/users/${alexId}/reset-link`)).status, 403);
  assert.equal((await apiClient(url).post(`/admin/users/${alexId}/reset-link`)).status, 401);
  assert.equal((await boss.post(`/admin/users/${id('boss@example.com')}/reset-link`)).status, 403);
  assert.equal((await boss.post('/admin/users/999999/reset-link')).status, 404);

  const reset = await boss.post(`/admin/users/${alexId}/reset-link`);
  assert.equal(reset.status, 202);
  assert.equal(JSON.stringify(reset.body).includes('token'), false);
  const token = tokenFromMail(sent, 'alex@example.com', '/reset-password');
  const confirmed = await apiClient(url).post('/auth/password-reset/confirm', {
    token,
    password: 'another long password',
  });
  assert.equal(confirmed.status, 200);

  // Already confirmed: nothing to resend.
  assert.equal((await boss.post(`/admin/users/${alexId}/verification`)).status, 409);

  await apiClient(url).post('/auth/signup', {
    name: 'sam',
    email: 'sam@example.com',
    password: PASSWORD,
  });
  const samId = id('sam@example.com');
  const before = sent.length;
  assert.equal((await boss.post(`/admin/users/${samId}/verification`)).status, 202);
  assert.equal(sent.length, before + 1);
  assert.equal(sent.at(-1)?.to, 'sam@example.com');

  users.setDisabled(samId, true);
  assert.equal((await boss.post(`/admin/users/${samId}/verification`)).status, 409);
  assert.equal((await boss.post(`/admin/users/${samId}/reset-link`)).status, 409);
});

test('signing out everywhere ends every session of that account', async (t) => {
  const { boss, alex, id } = await setup(t);
  const alexId = id('alex@example.com');
  assert.equal((await alex.get('/auth/me')).body.user.email, 'alex@example.com');
  assert.equal((await alex.post(`/admin/users/${alexId}/sign-out`)).status, 403);
  assert.equal((await boss.post(`/admin/users/${alexId}/sign-out`)).status, 200);
  assert.equal((await alex.get('/auth/me')).body.user, null);
  const page = await boss.get(`/admin/users/${alexId}`);
  assert.equal(page.body.sessions.count, 0);
  assert.ok(page.body.history.some((/** @type {any} */ e) => e.action === 'user.signed_out'));
});

test('a new address counts only once its owner confirms it with their password', async (t) => {
  const { url, sent, db, users, boss, alex, id } = await setup(t);
  const alexId = id('alex@example.com');

  assert.equal(
    (await alex.put(`/admin/users/${alexId}/email`, { email: 'x@example.com' })).status,
    403,
  );
  assert.equal(
    (await apiClient(url).put(`/admin/users/${alexId}/email`, { email: 'x@example.com' })).status,
    401,
  );
  assert.equal((await boss.put(`/admin/users/${alexId}/email`, { email: 'nope' })).status, 400);
  assert.equal(
    (await boss.put(`/admin/users/${alexId}/email`, { email: 'ALEX@example.com' })).status,
    400,
  );
  assert.equal(
    (await boss.put(`/admin/users/${alexId}/email`, { email: 'boss@example.com' })).status,
    409,
  );

  const res = await boss.put(`/admin/users/${alexId}/email`, { email: 'Alex.New@example.com' });
  assert.equal(res.status, 202);
  assert.equal(res.body.pendingEmail, 'alex.new@example.com');
  const notice = sent.find(
    (/** @type {any} */ m) =>
      m.to === 'alex@example.com' && m.text.includes('alex.new@example.com'),
  );
  assert.ok(notice, 'the old address hears about it');
  // Nothing changed yet: same address, still signed in, a reset still goes to the old address.
  const page = await boss.get(`/admin/users/${alexId}`);
  assert.equal(page.body.user.email, 'alex@example.com');
  assert.equal(page.body.pendingEmail, 'alex.new@example.com');
  assert.equal((await alex.get('/auth/me')).body.user.email, 'alex@example.com');
  assert.equal((await boss.post(`/admin/users/${alexId}/reset-link`)).status, 202);
  assert.equal(sent.at(-1)?.to, 'alex@example.com');
  // Forgot password with the new address finds nothing: a site admin can't take the account
  // over by giving it an address of their own.
  const before = sent.length;
  await apiClient(url).post('/auth/password-reset', { email: 'alex.new@example.com' });
  assert.equal(sent.length, before);

  const token = tokenFromMail(sent, 'alex.new@example.com', '/verify');
  const wrong = await apiClient(url).post('/auth/verify', { token, password: 'not the password' });
  assert.equal(wrong.status, 400);
  const verify = await apiClient(url).post('/auth/verify', { token, password: PASSWORD });
  assert.equal(verify.status, 200);
  const after = await boss.get(`/admin/users/${alexId}`);
  assert.equal(after.body.user.email, 'alex.new@example.com');
  assert.equal(typeof after.body.user.emailVerifiedAt, 'number');
  assert.equal(after.body.pendingEmail, null);
  assert.ok(after.body.history.some((/** @type {any} */ e) => e.action === 'user.email_changed'));
  // The reset link sent to the old address no longer works.
  const oldReset = tokenFromMail(sent, 'alex@example.com', '/reset-password');
  const reset = await apiClient(url).post('/auth/password-reset/confirm', {
    token: oldReset,
    password: 'another long password',
  });
  assert.equal(reset.status, 400);

  // An account with no password yet can't confirm a new address, so it can't be given one.
  db.prepare("UPDATE users SET password_hash = '!not-set' WHERE id = ?").run(alexId);
  assert.equal(
    (await boss.put(`/admin/users/${alexId}/email`, { email: 'third@example.com' })).status,
    409,
  );
});

test('deleting needs the address typed, never leaves a club without an Admin, and forgets the person', async (t) => {
  const { url, sent, db, boss, alex, nwr, id } = await setup(t);
  const alexId = id('alex@example.com');
  const audit = auditRepo(db);
  // Something Alex did, and something done about Alex.
  audit.add({ clubId: nwr.club.id, userId: alexId, action: 'club.updated', detail: {}, ip: null });
  audit.add({
    clubId: null,
    userId: id('boss@example.com'),
    action: 'user.disabled',
    detail: { name: 'alex', email: 'alex@example.com' },
    ip: null,
  });

  audit.add({
    clubId: nwr.club.id,
    userId: id('boss@example.com'),
    action: 'person.removed',
    detail: { userId: alexId, name: 'alex' },
    ip: null,
  });
  audit.add({
    clubId: null,
    userId: alexId,
    action: 'user.email_changed',
    detail: {
      userId: alexId,
      name: 'alex',
      email: 'alex.old@example.com',
      newEmail: 'alex@example.com',
    },
    ip: null,
  });
  // Made under the old address, before the change.
  audit.add({
    clubId: null,
    userId: null,
    action: 'user.disabled',
    detail: { name: 'alex', email: 'alex.old@example.com' },
    ip: null,
  });
  // Someone else uses an address Alex had once; entries about them stay as they are.
  await person({ url, sent }, 'alex.older@example.com');
  audit.add({
    clubId: null,
    userId: alexId,
    action: 'user.email_changed',
    detail: {
      userId: alexId,
      name: 'alex',
      email: 'alex.older@example.com',
      newEmail: 'alex.old@example.com',
    },
    ip: null,
  });
  audit.add({
    clubId: null,
    userId: null,
    action: 'user.enabled',
    detail: { userId: 4242, name: 'sam', email: 'alex.older@example.com' },
    ip: null,
  });
  // Something Alex did about someone else keeps that person.
  audit.add({
    clubId: nwr.club.id,
    userId: alexId,
    action: 'person.role_changed',
    detail: { userId: id('boss@example.com'), name: 'boss' },
    ip: null,
  });

  // The account page finds entries under an address it had before, without its id.
  const page = await boss.get(`/admin/users/${alexId}`);
  assert.ok(
    page.body.history.some(
      (/** @type {any} */ e) =>
        e.action === 'user.disabled' && e.detail.email === 'alex.old@example.com',
    ),
  );
  assert.equal(
    page.body.history.some((/** @type {any} */ e) => e.action === 'user.enabled'),
    false,
    'an entry about another account is not on this page',
  );

  assert.equal(
    (await alex.del(`/admin/users/${alexId}`, { confirm: 'alex@example.com' })).status,
    403,
  );
  assert.equal((await boss.del(`/admin/users/${alexId}`, { confirm: 'wrong' })).status, 400);
  assert.equal((await boss.del(`/admin/users/${alexId}`, {})).status, 400);
  const sole = await boss.del(`/admin/users/${alexId}`, { confirm: 'alex@example.com' });
  assert.equal(sole.status, 409);
  assert.match(sole.body.error.message, /only Admin/);

  // Give the club another Admin, then it can go.
  const users = usersRepo(db);
  membershipsRepo(db).upsert(nwr.club.id, id('boss@example.com'), 'admin');
  const gone = await boss.del(`/admin/users/${alexId}`, { confirm: ' Alex@Example.com ' });
  assert.equal(gone.status, 204);
  assert.equal(users.getById(alexId), null);
  assert.equal((await alex.get('/auth/me')).body.user, null);

  const history = (await boss.get('/admin/audit')).body.entries;
  const did = history.find((/** @type {any} */ e) => e.action === 'club.updated');
  assert.equal(did.userName, DELETED);
  const about = history.find((/** @type {any} */ e) => e.action === 'user.disabled');
  assert.equal(about.detail.email, DELETED);
  assert.equal(about.detail.name, DELETED);
  const deleted = history.find((/** @type {any} */ e) => e.action === 'user.deleted');
  assert.deepEqual(deleted.detail, { id: alexId });
  const removed = history.find((/** @type {any} */ e) => e.action === 'person.removed');
  assert.equal(removed.detail.name, DELETED);
  const changed = history.find((/** @type {any} */ e) => e.action === 'user.email_changed');
  assert.equal(changed.detail.newEmail, DELETED);
  assert.equal(changed.userName, DELETED);
  const role = history.find((/** @type {any} */ e) => e.action === 'person.role_changed');
  assert.equal(role.detail.name, 'boss');
  assert.equal(role.userName, DELETED);
  const other = history.find((/** @type {any} */ e) => e.action === 'user.enabled');
  assert.equal(other.detail.name, 'sam');
  assert.equal(other.detail.email, 'alex.older@example.com');
  const text = JSON.stringify(history.filter((/** @type {any} */ e) => e !== other));
  assert.equal(text.includes('alex@example.com'), false);
  assert.equal(text.includes('alex.old@example.com'), false);
  assert.equal(text.includes('"alex"'), false);
});
