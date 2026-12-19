// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { hashClubKey } from '../../src/clubs/keys.js';
import { hashLinkCode, normalizeLinkCode } from '../../src/clubs/linkCodes.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { mergeClubs } from '../../src/db/repos/clubMerge.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { linksRepo } from '../../src/db/repos/links.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { oldBackupsRepo } from '../../src/db/repos/oldBackups.js';
import { oldSiteRepo } from '../../src/db/repos/oldSite.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { apiClient } from '../helpers/client.js';
import { addClub, rm } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// Connecting an RM install to a club without copying keys (L12): pairing from RM (path A), a
// connect code from live (path B), one key shared by the club's computers, and the club's list
// of connected computers.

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

/** What RM's server sends to start a pairing. */
const start = (name = 'Trailer Pi', id = randomUUID()) => ({
  protocol: 1,
  rmVersion: '3.0.0',
  install: { id, name },
  club: { name: 'Northwest Region SCCA', shortName: 'NWR' },
  contact: { name: 'Alex', email: 'alex@example.com' },
});

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db } = server.running;
  const alex = await person(server, 'alex@example.com');
  const reg = await alex.post('/clubs', CLUB);
  assert.equal(reg.status, 201);
  const pat = await person(server, 'pat@example.com');
  const nwr = /** @type {import('../../src/db/repos/clubs.js').Club} */ (
    clubsRepo(db).getBySlug('nwr')
  );
  membershipsRepo(db).upsert(
    nwr.id,
    /** @type {any} */ (usersRepo(db).getByEmail('pat@example.com')).id,
    'manager',
  );
  server.running.app.locals.directory.refresh();
  const rmServer = apiClient(server.url);
  /** RM's server polling with its secret. @param {string} secret */
  const poll = (secret) => rmServer.post('/link/poll', {}, { authorization: `Bearer ${secret}` });
  /** Let the next poll through at once. @param {string} code */
  const unthrottle = (code) => {
    const link = linksRepo(db).byCode(
      hashLinkCode(/** @type {string} */ (normalizeLinkCode(code)), 'pair'),
    );
    linksRepo(db).polled(/** @type {any} */ (link).id, 0);
  };
  return { ...server, db, alex, pat, key: reg.body.key, rmServer, poll, unthrottle };
}

test('path A: RM pairs, an Admin approves on live, and RM collects the club’s key', async (t) => {
  const { url, sent, alex, pat, key, rmServer, poll, unthrottle } = await setup(t);

  assert.equal((await rmServer.post('/link/start', { protocol: 1 })).status, 400);
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).post('/link/start', start())).status,
    404,
  );
  const installId = randomUUID();
  const started = await rmServer.post('/link/start', start('Trailer Pi', installId));
  assert.equal(started.status, 201);
  const { code, pollSecret, url: page, interval } = started.body;
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(page, `http://live.axti.test/link/${code}`);
  assert.equal(interval, 5);

  assert.equal((await poll('not-the-secret')).status, 401);
  assert.deepEqual((await poll(pollSecret)).body, { status: 'waiting', interval: 5 });
  assert.equal((await poll(pollSecret)).status, 429);

  // The page needs a login; it shows the computer and the clubs this person is an Admin of.
  assert.equal((await apiClient(url).get(`/link/${code}`)).status, 401);
  const shown = await alex.get(`/link/${code.toLowerCase().replaceAll('-', '%20')}`);
  assert.equal(shown.status, 200);
  assert.equal(shown.body.install.name, 'Trailer Pi');
  assert.equal(shown.body.status, 'waiting');
  assert.equal(shown.body.prefill.contactEmail, 'alex@example.com');
  assert.deepEqual(shown.body.clubs, [
    { slug: 'nwr', name: 'Northwest Region SCCA', status: 'active' },
  ]);
  assert.equal((await alex.get('/link/ZZZZ-ZZZZ')).status, 404);

  // Only an Admin of the club approves; Managers and strangers can't.
  assert.equal((await apiClient(url).post(`/link/${code}/approve`, { club: 'nwr' })).status, 401);
  assert.equal((await pat.post(`/link/${code}/approve`, { club: 'nwr' })).status, 403);
  assert.equal((await alex.post(`/link/${code}/approve`, { club: 'NO SUCH' })).status, 400);
  const before = sent.length;
  const approved = await alex.post(`/link/${code}/approve`, { club: 'nwr' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.status, 'linked');
  assert.equal((await alex.post(`/link/${code}/approve`, { club: 'nwr' })).status, 409);
  // Every Admin is told.
  assert.ok(
    sent.slice(before).some((m) => m.to === 'alex@example.com' && /Trailer Pi/.test(m.text)),
  );

  unthrottle(code);
  const linked = await poll(pollSecret);
  assert.equal(linked.status, 200);
  assert.equal(linked.body.status, 'linked');
  // The club's own key: computers already using it stay connected.
  assert.equal(linked.body.key, key);
  assert.deepEqual(linked.body.club, {
    name: 'Northwest Region SCCA',
    slug: 'nwr',
    url: 'http://nwr.axti.test/',
  });
  unthrottle(code);
  assert.deepEqual((await poll(pollSecret)).body, { status: 'expired' });

  // RM names its install on hello; the club's computers list has it.
  const hello = await rmServer.get('/hello', {
    authorization: `Bearer ${key}`,
    'x-rm-install': installId,
  });
  assert.deepEqual(hello.body.install, { name: 'Trailer Pi' });
  const admin = await onClub(url, alex, 'nwr');
  const listed = await admin.get('/club/installs');
  assert.equal(listed.body.installs.length, 1);
  assert.equal(listed.body.installs[0].name, 'Trailer Pi');
  assert.equal(listed.body.installs[0].installId, undefined);
});

test('RM 3.0.0-alpha.5 polls with no body and no content type, and still collects its key', async (t) => {
  const { url, alex, key, rmServer, unthrottle } = await setup(t);
  const { code, pollSecret } = (await rmServer.post('/link/start', start('Old RM'))).body;
  assert.equal((await alex.post(`/link/${code}/approve`, { club: 'nwr' })).status, 200);
  unthrottle(code);
  // An IP address is the platform's host, so fetch (which can't set Host) reaches it.
  const res = await fetch(`${url}/api/v1/link/poll`, {
    method: 'POST',
    headers: { authorization: `Bearer ${pollSecret}` },
  });
  assert.equal(res.status, 200);
  const body = /** @type {{ status: string, key: string }} */ (await res.json());
  assert.equal(body.status, 'linked');
  assert.equal(body.key, key);
});

test('a second computer gets the same key; a club whose key live never kept gets a new one', async (t) => {
  const { db, url, alex, key, rmServer, poll, unthrottle, sent } = await setup(t);
  const pair = async (
    /** @type {string} */ name,
    /** @type {any} */ who,
    /** @type {string} */ slug,
  ) => {
    const { code, pollSecret } = (await rmServer.post('/link/start', start(name))).body;
    assert.equal((await who.post(`/link/${code}/approve`, { club: slug })).status, 200);
    unthrottle(code);
    return (await poll(pollSecret)).body;
  };
  assert.equal((await pair('Spare laptop', alex, 'nwr')).key, key);
  assert.equal((await pair('Trailer Pi', alex, 'nwr')).key, key);
  assert.equal((await rm(url, key).hello()).status, 200);

  // A club from before L12: live only has its key's hash, so the computer gets a new key and
  // every Admin is told the old one stopped working.
  const old = addClub(db, 'oreg');
  membershipsRepo(db).upsert(
    old.club.id,
    /** @type {any} */ (usersRepo(db).getByEmail('alex@example.com')).id,
    'admin',
  );
  const before = sent.length;
  const got = await pair('Timing laptop', alex, 'oreg');
  assert.notEqual(got.key, old.key);
  assert.equal((await rm(url, old.key).hello()).status, 401);
  assert.equal((await rm(url, got.key).hello()).status, 200);
  assert.ok(sent.slice(before).some((m) => /stopped working/.test(m.text)));
  // The next computer gets that new key.
  assert.equal((await pair('Spare', alex, 'oreg')).key, got.key);
});

test('a club waiting for review gets its key once approved; a turned-down pairing ends', async (t) => {
  const server = await setup(t);
  const { db, rmServer, poll, unthrottle } = server;
  const sam = await person(server, 'sam@example.com');
  const near = await sam.post('/clubs', {
    name: 'Northwest Regoin',
    shortName: 'NWRX',
    slug: 'nwrx',
    timeZone: 'America/Los_Angeles',
    confirmDifferent: true,
  });
  assert.equal(near.status, 202);
  const { code, pollSecret } = (await rmServer.post('/link/start', start())).body;
  // RM polled while waiting; right after approval its next poll is still on time.
  assert.equal((await poll(pollSecret)).body.status, 'waiting');
  const approved = await sam.post(`/link/${code}/approve`, { club: 'nwrx' });
  assert.equal(approved.body.status, 'review');
  assert.deepEqual((await poll(pollSecret)).body, { status: 'review', interval: 600 });

  const club = /** @type {any} */ (clubsRepo(db).getBySlug('nwrx'));
  clubsRepo(db).setStatus(club.id, 'active');
  unthrottle(code);
  const linked = await poll(pollSecret);
  assert.equal(linked.body.status, 'linked');
  assert.equal((await rm(server.url, linked.body.key).hello()).body.club.slug, 'nwrx');

  // Turned down on live: RM is told, and the code can't be approved any more.
  const other = (await rmServer.post('/link/start', start())).body;
  assert.equal((await sam.post(`/link/${other.code}/cancel`)).status, 200);
  assert.deepEqual((await poll(other.pollSecret)).body, { status: 'cancelled' });
  assert.equal((await sam.post(`/link/${other.code}/approve`, { club: 'nwrx' })).status, 409);
});

test('path B: an Admin makes a connect code, RM redeems it once', async (t) => {
  const { url, alex, pat, key, rmServer, db } = await setup(t);
  const admin = await onClub(url, alex, 'nwr');
  const manager = await onClub(url, pat, 'nwr');
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).post('/club/link-codes')).status,
    401,
  );
  assert.equal((await manager.post('/club/link-codes')).status, 403);
  const made = await admin.post('/club/link-codes');
  assert.equal(made.status, 201);

  const id = randomUUID();
  const body = {
    protocol: 1,
    rmVersion: '3.0.0',
    code: made.body.code,
    install: { id, name: 'Pi' },
  };
  assert.equal(
    (await rmServer.post('/link/redeem', { ...body, install: { id: 'x' } })).status,
    400,
  );
  assert.equal((await rmServer.post('/link/redeem', { ...body, code: 'ZZZZ-ZZZZ' })).status, 404);
  // Typed in lower case with look-alikes: still the code.
  const typed = made.body.code.toLowerCase().replace(/1/g, 'l').replace(/0/g, 'o');
  const redeemed = await rmServer.post('/link/redeem', { ...body, code: typed });
  assert.equal(redeemed.status, 200);
  assert.equal(redeemed.body.key, key);
  assert.equal((await rmServer.post('/link/redeem', body)).status, 404);

  // An expired code says so.
  linksRepo(db).insertCode({
    codeHash: hashLinkCode('ABCD2345', 'connect'),
    clubId: /** @type {any} */ (clubsRepo(db).getBySlug('nwr')).id,
    createdBy: null,
    expiresAt: Date.now() - 1000,
  });
  assert.equal((await rmServer.post('/link/redeem', { ...body, code: 'ABCD-2345' })).status, 410);

  // The club's computers: Managers see them, Admins remove them; RM's Disconnect removes itself.
  const listed = (await manager.get('/club/installs')).body.installs;
  assert.deepEqual(
    listed.map((/** @type {any} */ i) => i.name),
    ['Pi'],
  );
  assert.equal((await manager.del(`/club/installs/${listed[0].id}`)).status, 403);
  assert.equal((await admin.del('/club/installs/999')).status, 404);
  assert.equal((await admin.del(`/club/installs/${listed[0].id}`)).status, 204);
  await rmServer.post('/link/redeem', {
    ...body,
    code: (await admin.post('/club/link-codes')).body.code,
  });
  assert.equal((await rmServer.del('/link/install', { installId: id })).status, 401);
  const auth = { authorization: `Bearer ${key}` };
  const gone = await rmServer.del('/link/install', { installId: 'nope' }, auth);
  assert.equal(gone.status, 400);
  assert.equal((await rmServer.del('/link/install', { installId: id }, auth)).status, 200);
  assert.deepEqual((await manager.get('/club/installs')).body.installs, []);
  // The key still works: Disconnect only takes the computer off the list.
  assert.equal((await rm(url, key).hello()).status, 200);
});

test('connect codes can’t be guessed quickly', async (t) => {
  const { rmServer } = await setup(t);
  const body = { protocol: 1, code: 'ZZZZ-ZZZZ', install: { id: randomUUID(), name: 'Pi' } };
  for (let i = 0; i < 10; i++)
    assert.equal((await rmServer.post('/link/redeem', body)).status, 404);
  assert.equal((await rmServer.post('/link/redeem', body)).status, 429);
});

test('an install from RM 2.3 brings its old cloud key: it claims an old club or its backups', async (t) => {
  const { db, url, alex, rmServer, poll, unthrottle, key } = await setup(t);
  const oldKey = 'OLDCLUBKEY0123456789abcdefghijkl';
  // A club brought from the old site (L11), waiting to be claimed, with that cloud key.
  const old = clubsRepo(db).insert({
    slug: 'trr',
    name: 'Tri Rivers Region',
    shortName: 'TRR',
    website: '',
    nationalBody: 'SCCA',
    timeZone: 'UTC',
    status: /** @type {any} */ ('pending'),
    nameKey: 'trr',
    shortNameKey: 'trr',
    websiteHost: '',
    createdBy: null,
  });
  oldSiteRepo(db).setLegacyClub(old.id, 'legacy-1', true);
  clubKeysRepo(db).replace({
    clubId: old.id,
    kind: 'rm2-legacy',
    keyHash: hashClubKey(oldKey),
    prefix: oldKey.slice(0, 6),
    createdBy: null,
  });

  assert.equal(
    (await rmServer.post('/link/start', { ...start(), rm2CloudKey: 'x'.repeat(65) })).status,
    400,
  );
  const started = (await rmServer.post('/link/start', { ...start(), rm2CloudKey: oldKey })).body;
  const shown = await alex.get(`/link/${started.code}`);
  assert.deepEqual(shown.body.oldClub, { slug: 'trr', name: 'Tri Rivers Region' });
  // Not an Admin of it, but the key is the proof; it needs a time zone.
  const approve = (/** @type {any} */ body) => alex.post(`/link/${started.code}/approve`, body);
  assert.equal((await approve({ club: 'trr' })).status, 400);
  const claimed = await approve({ club: 'trr', timeZone: 'America/Chicago' });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.status, 'linked');
  assert.deepEqual(claimed.body.old, { status: 'claimed', backups: 0 });
  const now = /** @type {any} */ (clubsRepo(db).getById(old.id));
  assert.equal(now.status, 'active');
  assert.equal(now.unclaimed, false);
  assert.equal(
    membershipsRepo(db).roleOf(
      old.id,
      /** @type {any} */ (usersRepo(db).getByEmail('alex@example.com')).id,
    ),
    'admin',
  );
  unthrottle(started.code);
  const linked = (await poll(started.pollSecret)).body;
  assert.equal((await rm(url, linked.key).hello()).body.club.slug, 'trr');

  // Without the key, an unclaimed club is claimed first, even by one of its old Admins.
  const other = (await rmServer.post('/link/start', start())).body;
  oldSiteRepo(db).setLegacyClub(old.id, 'legacy-1b', true);
  assert.equal(
    (await alex.post(`/link/${other.code}/approve`, { club: 'trr', timeZone: 'UTC' })).status,
    409,
  );

  // An old key whose backups nobody claimed: approving for the Admin's club brings them over,
  // and the key becomes the club's RM 2.3 key.
  const backupKey = 'BACKUPKEY0123456789abcdefghijklm';
  oldBackupsRepo(db).insert({
    id: 'ob1',
    keyHash: hashClubKey(backupKey),
    oldClubId: 'legacy-2',
    clubName: 'NWR',
    label: 'Before the season',
    fileName: 'nwr.zip',
    size: 10,
    sha256: 'a'.repeat(64),
    storageKey: 'old/ob1',
    madeAt: Date.now(),
  });
  const third = (await rmServer.post('/link/start', { ...start(), rm2CloudKey: backupKey })).body;
  assert.equal((await alex.get(`/link/${third.code}`)).body.oldClub, null);
  const got = await alex.post(`/link/${third.code}/approve`, { club: 'nwr' });
  assert.deepEqual(got.body.old, { status: 'ok', backups: 1 });
  const nwr = /** @type {any} */ (clubsRepo(db).getBySlug('nwr'));
  assert.equal(clubKeysRepo(db).findLive(hashClubKey(backupKey))?.clubId, nwr.id);
  unthrottle(third.code);
  assert.equal((await poll(third.pollSecret)).body.key, key);
});

test('a new club key cancels connect codes and approved pairings made before it', async (t) => {
  const { url, alex, rmServer, poll, unthrottle } = await setup(t);
  const admin = await onClub(url, alex, 'nwr');
  const made = (await admin.post('/club/link-codes')).body;
  const pairing = (await rmServer.post('/link/start', start())).body;
  assert.equal((await alex.post(`/link/${pairing.code}/approve`, { club: 'nwr' })).status, 200);
  assert.equal((await admin.post('/club/key')).status, 201);
  unthrottle(pairing.code);
  assert.deepEqual((await poll(pairing.pollSecret)).body, { status: 'cancelled' });
  const install = { id: randomUUID(), name: 'Pi' };
  const redeemed = await rmServer.post('/link/redeem', { protocol: 1, code: made.code, install });
  assert.equal(redeemed.status, 410);
});

test('failed lookups lock out further codes; good redemptions don’t count', async (t) => {
  const { alex, rmServer, url } = await setup(t);
  const real = (await rmServer.post('/link/start', start())).body;
  for (let i = 0; i < 20; i++) assert.equal((await alex.get('/link/ZZZZ-ZZZZ')).status, 404);
  // Locked out: even the right code isn't looked up.
  assert.equal((await alex.get(`/link/${real.code}`)).status, 429);

  const admin = await onClub(url, alex, 'nwr');
  const install = { id: randomUUID(), name: 'Pi' };
  for (let i = 0; i < 12; i++) {
    const { code } = (await admin.post('/club/link-codes')).body;
    assert.equal((await rmServer.post('/link/redeem', { protocol: 1, code, install })).status, 200);
  }
  const bad = { protocol: 1, code: 'ZZZZ-ZZZZ', install };
  for (let i = 0; i < 10; i++) assert.equal((await rmServer.post('/link/redeem', bad)).status, 404);
  assert.equal((await rmServer.post('/link/redeem', bad)).status, 429);
});

test('a club from the old site is claimed before RM connects; expired pairings drop RM’s details', async (t) => {
  const { db, alex, rmServer } = await setup(t);
  const nwr = /** @type {any} */ (clubsRepo(db).getBySlug('nwr'));
  // Pretend the import made it: still pending and unclaimed, with alex as an old Admin.
  clubsRepo(db).setStatus(nwr.id, 'pending');
  oldSiteRepo(db).setLegacyClub(nwr.id, 'legacy-9', true);
  const { code } = (await rmServer.post('/link/start', start())).body;
  assert.deepEqual((await alex.get(`/link/${code}`)).body.clubs, []);
  const refused = await alex.post(`/link/${code}/approve`, { club: 'nwr' });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error.message, /Claim it first/);
  assert.equal((await alex.get(`/link/${code}`)).body.status, 'waiting');

  linksRepo(db).purge(Date.now() + 31 * 60 * 1000);
  const link = linksRepo(db).byCode(
    hashLinkCode(/** @type {string} */ (normalizeLinkCode(code)), 'pair'),
  );
  assert.deepEqual(link?.prefill, {});
});

test('merging clubs keeps the computers that use the key that moves', async (t) => {
  const { db, url, alex, rmServer, poll, unthrottle } = await setup(t);
  const { code, pollSecret } = (await rmServer.post('/link/start', start('Trailer Pi'))).body;
  await alex.post(`/link/${code}/approve`, { club: 'nwr' });
  unthrottle(code);
  await poll(pollSecret);
  const nwr = /** @type {any} */ (clubsRepo(db).getBySlug('nwr'));
  const other = clubsRepo(db).insert({
    slug: 'nwr2',
    name: 'NWR Two',
    shortName: 'NWR2',
    website: '',
    nationalBody: 'SCCA',
    timeZone: 'UTC',
    status: 'active',
    nameKey: 'nwr2',
    shortNameKey: 'nwr2',
    websiteHost: '',
    createdBy: null,
  });
  db.transaction(() => mergeClubs(db, nwr.id, other.id));
  assert.deepEqual(
    linksRepo(db)
      .installs(other.id)
      .map((i) => i.name),
    ['Trailer Pi'],
  );
  assert.ok(url);
});

test('before logging in, a waiting pairing shows what RM sent, to fill in sign-up', async (t) => {
  const { url, rmServer, sent } = await setup(t);
  const { code } = (await rmServer.post('/link/start', start('Trailer Pi'))).body;
  const visitor = apiClient(url);
  const preview = await visitor.get(`/link/${code}/preview`);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body.contact, { name: 'Alex', email: 'alex@example.com' });
  assert.equal(preview.body.clubName, 'Northwest Region SCCA');
  assert.equal(preview.body.install.name, 'Trailer Pi');
  assert.equal((await visitor.get('/link/ZZZZ-ZZZZ/preview')).status, 404);
  assert.equal(
    (await apiClient(url, { host: 'nwr.axti.test' }).get(`/link/${code}/preview`)).status,
    404,
  );

  // Signing up from there brings the person back to the pairing after the email link.
  const next = `/link/${code}`;
  const body = { name: 'Sam', email: 'sam@example.com', password: PASSWORD };
  assert.equal((await visitor.post('/auth/signup', { ...body, next: '//evil.test' })).status, 400);
  assert.equal((await visitor.post('/auth/signup', { ...body, next })).status, 202);
  const mail = sent.findLast((m) => m.to === 'sam@example.com');
  assert.match(mail.text, new RegExp(`/verify\\?token=[^&\\s]+&next=${encodeURIComponent(next)}`));
  // Already registered: the login link carries it.
  await visitor.post('/auth/signup', { ...body, email: 'alex@example.com', next });
  const again = sent.findLast((m) => m.to === 'alex@example.com');
  assert.ok(again.text.includes(`/login?next=${encodeURIComponent(next)}`));
});
