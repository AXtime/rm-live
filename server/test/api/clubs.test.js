// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashClubKey } from '../../src/clubs/keys.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { VERSION } from '../../src/version.js';
import { apiClient } from '../helpers/client.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

const PASSWORD = 'a long test password';

const CLUB = {
  name: 'Northwest Region SCCA',
  shortName: 'NWR',
  slug: 'nwr',
  website: 'https://nwr.example.org',
  nationalBody: 'SCCA',
  timeZone: 'America/Los_Angeles',
};

/**
 * A verified user logged in on the platform.
 * @param {{ url: string, sent: import('../../src/mail/mailer.js').Mail[] }} server
 * @param {string} email
 * @param {string} [name]
 */
async function verifiedUser({ url, sent }, email, name = 'Pat') {
  const api = apiClient(url);
  await api.post('/auth/signup', { name, email, password: PASSWORD });
  const res = await api.post('/auth/verify', {
    token: tokenFromMail(sent, email, '/verify'),
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  return api;
}

/**
 * Log `platform`'s user in on a club's host through a handoff.
 * @param {string} url
 * @param {ReturnType<typeof apiClient>} platform
 * @param {string} slug
 */
async function onClub(url, platform, slug) {
  const res = await platform.post('/auth/handoff', { slug });
  assert.equal(res.status, 200);
  const token = new URL(res.body.url).hash.slice(1);
  const club = apiClient(url, { host: `${slug}.axti.test` });
  assert.equal((await club.post('/auth/handoff/redeem', { token })).status, 200);
  return club;
}

/** The token in the last invitation sent to `to`. */
function inviteToken(/** @type {any[]} */ sent, /** @type {string} */ to) {
  for (const mail of [...sent].reverse()) {
    const match = mail.to === to && /\/invite#([A-Za-z0-9_-]{43})/.exec(mail.text);
    if (match) return match[1];
  }
  throw new Error(`No invitation sent to ${to}`);
}

/** A server with one registered club `nwr` and its Admin logged in on both hosts. */
async function withClub(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const platform = await verifiedUser(server, 'admin@example.com', 'Alex Admin');
  const reg = await platform.post('/clubs', CLUB);
  assert.equal(reg.status, 201);
  const admin = await onClub(server.url, platform, 'nwr');
  return { ...server, platform, admin, key: /** @type {string} */ (reg.body.key) };
}

test('registering a club needs a verified login on the platform, and checks the body', async (t) => {
  const server = await startTestServer(t);
  assert.equal((await apiClient(server.url).post('/clubs', CLUB)).status, 401);

  const unverified = apiClient(server.url);
  await unverified.post('/auth/signup', { name: 'U', email: 'u@example.com', password: PASSWORD });
  await unverified.post('/auth/login', { email: 'u@example.com', password: PASSWORD });
  assert.equal((await unverified.post('/clubs', CLUB)).status, 403);

  const api = await verifiedUser(server, 'pat@example.com');
  const bad = await api.post('/clubs', { ...CLUB, slug: 'No--Good', timeZone: 'Mars/Base' });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.fields.slug);
  assert.ok(bad.body.error.fields.timeZone);
  assert.equal((await api.post('/clubs', { ...CLUB, slug: 'admin' })).status, 409);

  const onClubHost = apiClient(server.url, { host: 'nwr.axti.test' });
  assert.equal((await onClubHost.post('/clubs', CLUB)).status, 401);
});

test('a registered club is live on its subdomain at once, with a key shown once', async (t) => {
  const { url, platform, admin, key } = await withClub(t);
  assert.match(key, /^rml_[A-Za-z0-9_-]{43}$/);

  const site = await apiClient(url, { host: 'nwr.axti.test' }).get('/site');
  assert.deepEqual(site.body, {
    kind: 'club',
    club: {
      name: CLUB.name,
      slug: 'nwr',
      timeZone: CLUB.timeZone,
      shortName: CLUB.shortName,
      website: CLUB.website,
      nationalBody: CLUB.nationalBody,
    },
    platformHome: 'http://live.axti.test/',
    source: { url: 'https://github.com/AXtime/rm-live', version: VERSION },
    contact: null,
    humanCheck: null,
  });

  const mine = await platform.get('/my/clubs');
  assert.deepEqual(mine.body.clubs, [
    {
      id: 1,
      slug: 'nwr',
      name: CLUB.name,
      status: 'active',
      unclaimed: false,
      role: 'admin',
      url: 'http://nwr.axti.test/',
    },
  ]);

  const membership = await admin.get('/club/membership');
  assert.equal(membership.body.role, 'admin');
  const keyInfo = await admin.get('/club/key');
  assert.equal(keyInfo.body.key.prefix, key.slice(0, 12));
  assert.equal(JSON.stringify(keyInfo.body).includes(key), false, 'the key is never shown again');
});

test('slug check says why a slug is taken and offers free ones', async (t) => {
  const { platform } = await withClub(t);
  const taken = await platform.get(
    '/clubs/slug-check?slug=nwr&name=Northwest%20Region&shortName=NWR',
  );
  assert.equal(taken.body.available, false);
  assert.equal(taken.body.reason, 'Another club uses that address');
  assert.ok(!taken.body.suggestions.includes('nwr'));
  assert.ok(taken.body.suggestions.includes('northwest'));

  const reserved = await platform.get('/clubs/slug-check?slug=www');
  assert.equal(reserved.body.reason, 'That address is reserved');
  const free = await platform.get('/clubs/slug-check?slug=seattle-ax');
  assert.equal(free.body.available, true);
});

test('a clear duplicate is refused; a near one waits for the site admin', async (t) => {
  const server = await withClub(t);
  const other = await verifiedUser(server, 'other@example.com', 'Olly');

  const dup = await other.post('/clubs', { ...CLUB, slug: 'nwr2', shortName: 'NWRS' });
  assert.equal(dup.status, 409);
  assert.match(dup.body.error.message, /already on RM Live/);

  const nearBody = {
    ...CLUB,
    name: 'Northwest Regoin',
    shortName: 'NWRX',
    slug: 'nwrx',
    website: null,
  };
  const warned = await other.post('/clubs', nearBody);
  assert.equal(warned.status, 409);
  assert.ok(warned.body.error.fields.confirmDifferent);

  // A site admin exists to be told.
  const boss = await verifiedUser(server, 'boss@example.com', 'Boss');
  usersRepo(server.running.db).setSiteAdmin(3, true);
  const before = server.sent.length;
  const pending = await other.post('/clubs', { ...nearBody, confirmDifferent: true });
  assert.equal(pending.status, 202);
  assert.equal(pending.body.club.status, 'pending');
  assert.equal(pending.body.key, null);
  assert.equal(server.sent.length, before + 1);
  assert.equal(server.sent.at(-1)?.to, 'boss@example.com');
  assert.match(server.sent.at(-1)?.text ?? '', /Looks like: Northwest Region SCCA/);

  // Not served until approved.
  const site = await apiClient(server.url, { host: 'nwrx.axti.test' }).get('/site');
  assert.equal(site.status, 404);

  const queue = await boss.get('/admin/approvals');
  assert.equal(queue.body.approvals.length, 1);
  const id = queue.body.approvals[0].id;
  assert.equal((await other.post(`/admin/approvals/${id}`, { decision: 'approved' })).status, 403);
  assert.equal((await boss.post(`/admin/approvals/${id}`, { decision: 'maybe' })).status, 400);
  assert.equal((await boss.post(`/admin/approvals/${id}`, { decision: 'approved' })).status, 200);
  assert.equal((await boss.post(`/admin/approvals/${id}`, { decision: 'rejected' })).status, 409);
  assert.match(server.sent.at(-1)?.subject ?? '', /is live on RM Live/);
  const live = await apiClient(server.url, { host: 'nwrx.axti.test' }).get('/site');
  assert.equal(live.status, 200);
});

test('rejecting a waiting club deletes it and frees its address', async (t) => {
  const server = await startTestServer(t);
  const boss = await verifiedUser(server, 'boss@example.com', 'Boss');
  usersRepo(server.running.db).setSiteAdmin(1, true);
  const pat = await verifiedUser(server, 'pat@example.com');
  const res = await pat.post('/clubs', {
    ...CLUB,
    name: 'Porsche Fans',
    shortName: 'PF',
    slug: 'porsche',
    confirmDifferent: true,
  });
  assert.equal(res.status, 202);
  const [approval] = (await boss.get('/admin/approvals')).body.approvals;
  assert.equal(approval.reason, 'sanctioning-body or brand name');
  await boss.post(`/admin/approvals/${approval.id}`, { decision: 'rejected' });
  assert.deepEqual((await pat.get('/my/clubs')).body.clubs, []);
  assert.equal((await pat.get('/clubs/slug-check?slug=porsche')).body.available, true);
  assert.match(server.sent.at(-1)?.subject ?? '', /was not added/);
});

test('a login handoff works once, for one club host, within a minute', async (t) => {
  const { url, platform } = await withClub(t);
  const res = await platform.post('/auth/handoff', { slug: 'nwr' });
  assert.match(res.body.url, /^http:\/\/nwr\.axti\.test\/handoff#[A-Za-z0-9_-]{43}$/);
  const token = new URL(res.body.url).hash.slice(1);

  const elsewhere = apiClient(url, { host: 'other.axti.test' });
  assert.equal((await elsewhere.post('/auth/handoff/redeem', { token })).status, 404);

  const club = apiClient(url, { host: 'nwr.axti.test' });
  assert.equal((await club.post('/auth/handoff/redeem', { token })).status, 200);
  assert.equal((await club.get('/auth/me')).body.user.email, 'admin@example.com');
  const again = apiClient(url, { host: 'nwr.axti.test' });
  assert.equal((await again.post('/auth/handoff/redeem', { token })).status, 400);

  assert.equal((await platform.post('/auth/handoff', { slug: 'nobody' })).status, 404);
  assert.equal((await apiClient(url).post('/auth/handoff', { slug: 'nwr' })).status, 401);
});

test('invitations: an Admin invites, the person accepts as new, and Admins hear about it', async (t) => {
  const { url, sent, admin } = await withClub(t);
  const anon = apiClient(url, { host: 'nwr.axti.test' });
  assert.equal(
    (await anon.post('/club/invitations', { email: 'm@example.com', role: 'manager' })).status,
    401,
  );
  assert.equal(
    (await admin.post('/club/invitations', { email: 'nope', role: 'boss' })).status,
    400,
  );

  const res = await admin.post('/club/invitations', { email: 'Mo@Example.com', role: 'manager' });
  assert.equal(res.status, 201);
  assert.equal(res.body.invitation.email, 'mo@example.com');
  const token = inviteToken(sent, 'mo@example.com');
  assert.match(
    sent.find((m) => m.to === 'mo@example.com')?.text ?? '',
    /http:\/\/nwr\.axti\.test\/invite#/,
  );

  const preview = await anon.post('/club/invitations/preview', { token });
  assert.equal(preview.body.clubName, CLUB.name);
  assert.equal(preview.body.role, 'manager');
  assert.equal(preview.body.hasAccount, false);

  const before = sent.length;
  const joined = await anon.post('/club/invitations/accept-new', {
    token,
    name: 'Mo Manager',
    password: PASSWORD,
  });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.user.emailVerified, true);
  assert.equal((await anon.get('/club/membership')).body.role, 'manager');
  assert.ok(
    sent
      .slice(before)
      .some((m) => m.to === 'admin@example.com' && /joined as Manager/.test(m.subject)),
  );

  // The link worked once.
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).post('/club/invitations/preview', { token }))
      .status,
    400,
  );

  const people = await admin.get('/club/people');
  assert.deepEqual(
    people.body.people.map((/** @type {any} */ p) => [p.name, p.role]),
    [
      ['Alex Admin', 'admin'],
      ['Mo Manager', 'manager'],
    ],
  );
});

test('accepting needs the invited address; an existing account accepts by logging in', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin } = server;
  await admin.post('/club/invitations', { email: 'sam@example.com', role: 'admin' });
  const token = inviteToken(sent, 'sam@example.com');

  const wrong = await onClub(url, await verifiedUser(server, 'wrong@example.com'), 'nwr');
  assert.equal((await wrong.post('/club/invitations/accept', { token })).status, 403);

  const samPlatform = await verifiedUser(server, 'sam@example.com', 'Sam');
  const sam = await onClub(url, samPlatform, 'nwr');
  const anon = apiClient(url, { host: 'nwr.axti.test' });
  assert.equal(
    (await anon.post('/club/invitations/accept-new', { token, name: 'X', password: PASSWORD }))
      .status,
    409,
  );
  const accepted = await sam.post('/club/invitations/accept', { token });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.role, 'admin');
});

test('Managers see people and the key, but change neither', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin } = server;
  await admin.post('/club/invitations', { email: 'mo@example.com', role: 'manager' });
  await admin.post('/club/invitations', { email: 'later@example.com', role: 'manager' });
  const mo = apiClient(url, { host: 'nwr.axti.test' });
  await mo.post('/club/invitations/accept-new', {
    token: inviteToken(sent, 'mo@example.com'),
    name: 'Mo',
    password: PASSWORD,
  });
  const people = await mo.get('/club/people');
  assert.equal(people.status, 200);
  assert.deepEqual(people.body.invitations, [], 'only Admins see invitations');
  assert.equal((await mo.get('/club/key')).status, 200);
  assert.equal((await mo.post('/club/key')).status, 403);
  assert.equal((await mo.get('/club/rm2-key')).status, 200);
  assert.equal((await mo.post('/club/rm2-key')).status, 403);
  assert.equal(
    (await mo.post('/club/invitations', { email: 'x@example.com', role: 'admin' })).status,
    403,
  );
  assert.equal((await mo.patch('/club/people/2', { role: 'admin' })).status, 403);
  assert.equal((await mo.del('/club/people/1')).status, 403);
  assert.equal((await mo.get('/club/audit')).status, 403);
  const adminView = await admin.get('/club/people');
  assert.deepEqual(
    adminView.body.invitations.map((/** @type {any} */ i) => i.email),
    ['later@example.com'],
  );
});

test('a club always keeps one Admin', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin } = server;
  assert.equal((await admin.patch('/club/people/1', { role: 'manager' })).status, 409);
  assert.equal((await admin.del('/club/people/1')).status, 409);

  await admin.post('/club/invitations', { email: 'mo@example.com', role: 'manager' });
  const mo = apiClient(url, { host: 'nwr.axti.test' });
  await mo.post('/club/invitations/accept-new', {
    token: inviteToken(sent, 'mo@example.com'),
    name: 'Mo',
    password: PASSWORD,
  });
  assert.equal((await admin.patch('/club/people/2', { role: 'admin' })).status, 200);
  assert.equal((await admin.patch('/club/people/1', { role: 'manager' })).status, 200);
  assert.equal((await mo.del('/club/people/1')).status, 204);
  assert.equal((await mo.del('/club/people/2')).status, 409, 'the last Admin cannot leave');
  assert.equal((await mo.patch('/club/people/99', { role: 'admin' })).status, 404);
  assert.equal((await mo.patch('/club/people/abc', { role: 'admin' })).status, 400);
});

test('rotating the key stops the old one, emails Admins and is in the history', async (t) => {
  const { admin, key, sent, running } = await withClub(t);
  const keys = clubKeysRepo(running.db);
  assert.ok(keys.findLive(hashClubKey(key)));
  const before = sent.length;
  const res = await admin.post('/club/key');
  assert.equal(res.status, 201);
  assert.notEqual(res.body.key, key);
  assert.equal(keys.findLive(hashClubKey(key)), null);
  assert.ok(keys.findLive(hashClubKey(res.body.key)));
  assert.ok(sent.slice(before).some((m) => /new club key was made/.test(m.subject)));
  assert.equal(
    sent.slice(before).some((m) => m.text.includes(res.body.key)),
    false,
    'never emailed',
  );

  const history = await admin.get('/club/audit');
  assert.deepEqual(
    history.body.entries.map((/** @type {any} */ e) => e.action),
    ['key.rotated', 'key.created', 'club.registered'],
  );
  assert.equal(JSON.stringify(history.body).includes(res.body.key), false);
});

test('the RM 2.3 key is separate from the club key, 32 characters, and rotates on its own', async (t) => {
  const { admin, key, running } = await withClub(t);
  const keys = clubKeysRepo(running.db);
  assert.deepEqual((await admin.get('/club/rm2-key')).body, { key: null });
  const first = await admin.post('/club/rm2-key');
  assert.equal(first.status, 201);
  assert.match(first.body.key, /^rm2_[A-Za-z0-9_-]{28}$/, 'RM 2.3 needs exactly 32 characters');
  assert.equal(keys.findLive(hashClubKey(first.body.key))?.kind, 'rm2-legacy');
  assert.ok(keys.findLive(hashClubKey(key)), 'the RM 3 key still works');
  const second = await admin.post('/club/rm2-key');
  assert.equal(keys.findLive(hashClubKey(first.body.key)), null);
  assert.equal((await admin.get('/club/rm2-key')).body.key.prefix, second.body.key.slice(0, 12));
  const history = await admin.get('/club/audit');
  assert.deepEqual(
    history.body.entries.slice(0, 2).map((/** @type {any} */ e) => e.action),
    ['rm2key.rotated', 'rm2key.created'],
  );
});

test('one club’s Admin cannot touch another club', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin } = server;
  const otherPlatform = await verifiedUser(server, 'other@example.com', 'Olly');
  const reg = await otherPlatform.post('/clubs', {
    name: 'Seattle Autocross',
    shortName: 'SEAX',
    slug: 'seax',
    timeZone: 'America/Los_Angeles',
  });
  assert.equal(reg.status, 201);
  const other = await onClub(url, otherPlatform, 'seax');
  await other.post('/club/invitations', { email: 'x@example.com', role: 'manager' });
  const seaxToken = inviteToken(sent, 'x@example.com');

  // The nwr Admin's session is for nwr's host only.
  const replay = apiClient(url, { host: 'seax.axti.test' });
  replay.cookie = admin.cookie;
  assert.equal((await replay.get('/club/people')).status, 401);

  // Logged in on seax, but not a member there.
  const nwrAdminOnSeax = await onClub(url, server.platform, 'seax');
  assert.equal((await nwrAdminOnSeax.get('/club/people')).status, 403);
  assert.equal((await nwrAdminOnSeax.post('/club/key')).status, 403);
  assert.equal((await nwrAdminOnSeax.post('/club/rm2-key')).status, 403);
  assert.equal((await nwrAdminOnSeax.del('/club/people/2')).status, 403);

  // Another club's invitation, by token or id, doesn't exist here.
  assert.equal((await admin.post('/club/invitations/preview', { token: seaxToken })).status, 400);
  const seaxInvites = (await other.get('/club/people')).body.invitations;
  assert.equal((await admin.del(`/club/invitations/${seaxInvites[0].id}`)).status, 404);

  // Club routes don't exist on the platform.
  assert.equal((await server.platform.get('/club/people')).status, 404);
});

test('a site admin can act as any club’s Admin', async (t) => {
  const server = await withClub(t);
  const bossPlatform = await verifiedUser(server, 'boss@example.com', 'Boss');
  usersRepo(server.running.db).setSiteAdmin(2, true);
  const boss = await onClub(server.url, bossPlatform, 'nwr');
  assert.equal((await boss.get('/club/people')).status, 200);
  assert.equal((await boss.get('/club/audit')).status, 200);
});

test('a site admin who is also a Manager still sees invitations', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin, running } = server;
  await admin.post('/club/invitations', { email: 'mo@example.com', role: 'manager' });
  await admin.post('/club/invitations', { email: 'later@example.com', role: 'manager' });
  const mo = apiClient(url, { host: 'nwr.axti.test' });
  await mo.post('/club/invitations/accept-new', {
    token: inviteToken(sent, 'mo@example.com'),
    name: 'Mo',
    password: PASSWORD,
  });
  usersRepo(running.db).setSiteAdmin(2, true);
  const people = await mo.get('/club/people');
  assert.deepEqual(
    people.body.invitations.map((/** @type {any} */ i) => i.email),
    ['later@example.com'],
  );
});

test('a demoted Admin is told, and withdrawing an invitation emails the Admins', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin } = server;
  await admin.post('/club/invitations', { email: 'mo@example.com', role: 'admin' });
  const mo = apiClient(url, { host: 'nwr.axti.test' });
  await mo.post('/club/invitations/accept-new', {
    token: inviteToken(sent, 'mo@example.com'),
    name: 'Mo',
    password: PASSWORD,
  });
  let before = sent.length;
  assert.equal((await admin.patch('/club/people/2', { role: 'manager' })).status, 200);
  const told = sent.slice(before).map((m) => m.to);
  assert.ok(told.includes('mo@example.com'), 'the demoted Admin hears about it');
  assert.ok(told.includes('admin@example.com'));

  const invited = await admin.post('/club/invitations', { email: 'x@example.com', role: 'admin' });
  before = sent.length;
  assert.equal((await admin.del(`/club/invitations/${invited.body.invitation.id}`)).status, 204);
  const notice = sent.slice(before);
  assert.deepEqual(
    notice.map((m) => m.to),
    ['admin@example.com'],
  );
  assert.match(notice[0]?.text ?? '', /invitation to x@example\.com was withdrawn/);
});

test('accepting as a new account checks the address before hashing, and is rate limited', async (t) => {
  const server = await withClub(t);
  const { url, sent, admin } = server;
  // An invitation to an address that already has an account.
  await admin.post('/club/invitations', { email: 'admin2@example.com', role: 'manager' });
  await verifiedUser(server, 'admin2@example.com', 'Second');
  const token = inviteToken(sent, 'admin2@example.com');
  const anon = apiClient(url, { host: 'nwr.axti.test' });
  const statuses = [];
  for (let i = 0; i < 21; i++) {
    statuses.push(
      (await anon.post('/club/invitations/accept-new', { token, name: 'X', password: PASSWORD }))
        .status,
    );
  }
  assert.deepEqual(statuses.slice(0, 20), Array(20).fill(409));
  assert.equal(statuses[20], 429);
});

test('a password reset cancels login handoffs made before it', async (t) => {
  const server = await withClub(t);
  const { url, sent, platform } = server;
  const res = await platform.post('/auth/handoff', { slug: 'nwr' });
  const token = new URL(res.body.url).hash.slice(1);
  await apiClient(url).post('/auth/password-reset', { email: 'admin@example.com' });
  await apiClient(url).post('/auth/password-reset/confirm', {
    token: tokenFromMail(sent, 'admin@example.com', '/reset-password'),
    password: 'a brand new password',
  });
  const redeem = await apiClient(url, { host: 'nwr.axti.test' }).post('/auth/handoff/redeem', {
    token,
  });
  assert.equal(redeem.status, 400);
});
