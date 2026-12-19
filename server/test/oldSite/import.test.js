// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { io as connect } from 'socket.io-client';
import { main } from '../../src/cli/importOldSite.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { oldSiteRepo } from '../../src/db/repos/oldSite.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { importOldSite } from '../../src/oldSite/import.js';
import { writeBson } from '../helpers/bson.js';
import { apiClient } from '../helpers/client.js';
import { addClub } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';
import { tempDir } from '../helpers/tmp.js';

// The old live.axti.me's data (L11), made up here in the shape its database had. Nothing is
// public until a club is claimed and an Admin chooses to show its old results.

const oid = (/** @type {number} */ n) => n.toString(16).padStart(24, '0');
const CLUB_A = oid(0xa1);
const CLUB_B = oid(0xb1);
const CLUB_C = oid(0xc1);
const EVENT = oid(0xe1);
const KEY_B = 'old-cloud-key-of-club-b-0001';
const KEY_C = 'old-cloud-key-of-club-c-0001';
const PASSWORD = 'a long test password';

/** @param {number} n @param {string} club @param {string} first */
const participant = (n, club, first) => ({
  _id: oid(0x500 + n),
  club,
  clubEventId: EVENT,
  clubParticipantId: oid(n),
  event: oid(0x600),
  memberId: oid(900 + n),
  driver: {
    name: `${first} Example`,
    firstName: first,
    lastName: 'Example',
    carNumber: String(10 + n),
    car: { description: 'Red Miata', make: 'Mazda', model: 'Miata', year: 1999, color: 'Red' },
    currentEmail: `${first.toLowerCase()}@example.com`,
  },
  axClass: { name: 'SS', paxClass: '', index: 0.833, isLadies: false, category: 'Street' },
  runGroup: { name: 'Heat 1', color: 'red', label: 'H1' },
  paid: true,
  bestTime: n === 1 ? 45.123 : 0,
  rankOverall: n === 1 ? 1 : 0,
});

/** @param {string} club */
const dump = (club) => ({
  events: [
    {
      _id: oid(0x600),
      club,
      clubEventId: EVENT,
      date: new Date(Date.UTC(2019, 5, 2)),
      dateInt: 20190602,
      eventNumber: 3,
      location: 'Packwood',
      name: '',
      season: 2019,
    },
  ],
  participants: [participant(1, club, 'Ann'), participant(2, club, 'Bo')],
  runs: [
    {
      _id: oid(0x700),
      club,
      clubEventId: EVENT,
      clubRunId: oid(101),
      clubParticipantId: oid(1),
      participantId: oid(0x501),
      memberId: oid(901),
      runNumber: 1,
      driverRunNumber: 1,
      session: 1,
      status: 'F',
      rawTime: 45.123,
      totalTime: 45.123,
      paxTime: 37.587,
      cones: 0,
      isDnf: false,
      getsRerun: false,
      isOff: false,
      coneHits: [],
    },
  ],
});

/** Write a made-up dump folder. @param {import('node:test').TestContext} t */
function makeDump(t) {
  const dir = tempDir(t);
  const a = dump(CLUB_A);
  const write = (/** @type {string} */ name, /** @type {any[]} */ docs) =>
    writeFileSync(path.join(dir, `${name}.bson`), writeBson(docs));
  write('clubs', [
    {
      _id: CLUB_A,
      id: 'clubAid',
      name: 'Tri Rivers Region',
      shortName: 'TRR',
      website: 'https://tr.example.org',
      active: true,
    },
    {
      _id: CLUB_B,
      id: 'clubBid',
      name: 'Basin Autocross',
      shortName: 'BAX',
      cloudKey: KEY_B,
      active: true,
    },
    {
      _id: CLUB_C,
      id: 'clubCid',
      name: 'Coast Sports Cars',
      shortName: 'CSC',
      cloudKey: KEY_C,
      active: true,
    },
  ]);
  write('events', a.events);
  write('participants', a.participants);
  write('runs', a.runs);
  write('resultfiles', [
    {
      _id: oid(0x800),
      id: 'oldRpt01',
      club: CLUB_A,
      eventId: EVENT,
      name: 'Event 3',
      season: '2019',
      eventNumber: 3,
      eventDateInt: '20190602',
      data: deflateSync(Buffer.from('<html><body>Results sheet</body></html>')).toString('base64'),
      dateUploaded: new Date(Date.UTC(2019, 5, 2, 20)),
    },
  ]);
  write('users', [
    {
      _id: oid(0x900),
      email: 'Old.Admin@example.com',
      name: 'Old Admin',
      password: 'not-a-real-hash',
      // The old site's owner role: it imports as the club's Admin at most (L17).
      role: 'admin',
      club: CLUB_A,
      enabled: true,
      emailVerified: true,
      mobile: '555-0100',
    },
    { _id: oid(0x901), email: 'gone@example.com', name: 'Gone', role: 'user', enabled: false },
  ]);
  return dir;
}

/** GET a page (not the API) with a Host header. @param {string} url @param {string} host @param {string} p */
function page(url, host, p) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request(
      { hostname: base.hostname, port: base.port, path: p, method: 'GET', headers: { host } },
      (res) => {
        res.resume();
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            location: res.headers.location,
            ...(res.headers.location ? { cache: res.headers['cache-control'] } : {}),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** @param {{ url: string, sent: any[] }} server @param {string} email */
async function person({ url, sent }, email) {
  const api = apiClient(url);
  await api.post('/auth/signup', { name: email.split('@')[0], email, password: PASSWORD });
  await api.post('/auth/verify', {
    token: tokenFromMail(sent, email, '/verify'),
    password: PASSWORD,
  });
  return api;
}

/** @param {string} url @param {any} platform @param {string} slug */
async function onClub(url, platform, slug) {
  const res = await platform.post('/auth/handoff', { slug });
  assert.equal(res.status, 200);
  const api = apiClient(url, { host: `${slug}.axti.test` });
  await api.post('/auth/handoff/redeem', { token: new URL(res.body.url).hash.slice(1) });
  return api;
}

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db } = server.running;
  const storage = server.running.app.locals.storage;
  // Club C is already here: it claimed its old backups with its old key (L7).
  const here = addClub(db, 'coast');
  const { clubKeysRepo } = await import('../../src/db/repos/clubKeys.js');
  const { hashClubKey } = await import('../../src/clubs/keys.js');
  clubKeysRepo(db).replace({
    clubId: here.club.id,
    kind: 'rm2-legacy',
    keyHash: hashClubKey(KEY_C),
    prefix: KEY_C.slice(0, 6),
    createdBy: null,
  });
  // An RM 2.3 backup club A saved to the old site (L7), filed under its old id.
  const { oldBackupsRepo } = await import('../../src/db/repos/oldBackups.js');
  oldBackupsRepo(db).insert({
    id: 'oldbk0001',
    keyHash: 'f'.repeat(64),
    oldClubId: CLUB_A,
    clubName: 'Tri Rivers Region',
    label: 'season',
    fileName: 'axtime-backup_season_20190602-1200.zip',
    size: 10,
    sha256: 'e'.repeat(64),
    storageKey: 'old-backups/test.zip.rmlb',
    madeAt: Date.UTC(2019, 5, 2, 12),
  });
  const dir = makeDump(t);
  const summary = await importOldSite({ db, storage, dir });
  server.running.app.locals.directory.refresh();
  return { ...server, db, storage, dir, summary, here };
}

test('imports clubs, keys, events, results and accounts, once, without private data', async (t) => {
  const { db, storage, dir, summary, here } = await setup(t);
  assert.deepEqual(summary.clubs, { added: 2, linked: 1, already: 0 });
  assert.deepEqual(summary.events, { added: 1, already: 0, empty: 0 });
  assert.deepEqual(summary.reports, { added: 1, already: 0 });
  assert.deepEqual(summary.users, { added: 1, existing: 0, memberships: 1, waiting: 0 });
  assert.deepEqual(summary.skipped, []);

  const clubs = clubsRepo(db);
  const a = /** @type {any} */ (clubs.getBySlug('trr'));
  assert.equal(a.status, 'pending');
  assert.equal(a.unclaimed, true);
  assert.equal(a.oldResultsShown, false);
  assert.equal(/** @type {any} */ (clubs.getById(here.club.id)).unclaimed, false);

  const user = /** @type {any} */ (usersRepo(db).getByEmail('old.admin@example.com'));
  assert.equal(user.emailVerifiedAt, null);
  assert.equal(user.isSiteAdmin, false, 'the old site never makes a site admin');
  assert.equal(usersRepo(db).getByEmail('gone@example.com'), null);

  // Nothing private was kept: no member ids, contact details or phone numbers.
  const everything = JSON.stringify(
    db
      .prepare(
        `SELECT (SELECT json_group_array(data) FROM event_rows) AS rows,
           (SELECT json_group_array(json_object('e', email, 'p', password_hash)) FROM users) AS u`,
      )
      .get(),
  );
  for (const secret of [
    'memberId',
    oid(901),
    'ann@example.com',
    '555-0100',
    'not-a-real-hash',
    KEY_B,
  ]) {
    assert.ok(!everything.includes(secret), secret);
  }

  // Run again: nothing new.
  const again = await importOldSite({ db, storage, dir });
  assert.deepEqual(again.clubs, { added: 0, linked: 0, already: 3 });
  assert.equal(again.events.added + again.reports.added + again.users.added, 0);
  assert.equal(again.users.memberships, 0);
});

test('nothing shows until the club is claimed and an Admin opts in', async (t) => {
  const server = await setup(t);
  const { url, sent } = server;
  const tr = apiClient(url, { host: 'trr.axti.test' });
  assert.equal((await tr.get('/events')).status, 404);
  assert.equal((await page(url, 'live.axti.test', `/club/${CLUB_A}`)).status !== 302, true);

  // The old Admin takes the account back with a reset link: the old password never works.
  const owner = apiClient(url);
  const email = 'old.admin@example.com';
  assert.equal((await owner.post('/auth/login', { email, password: PASSWORD })).status, 401);
  await owner.post('/auth/password-reset', { email });
  const reset = await owner.post('/auth/password-reset/confirm', {
    token: tokenFromMail(sent, email, '/reset-password'),
    password: PASSWORD,
  });
  assert.equal(reset.status, 200);
  const mine = await owner.get('/my/clubs');
  assert.deepEqual(
    mine.body.clubs.map((/** @type {any} */ c) => [c.slug, c.status, c.unclaimed, c.role]),
    [['trr', 'pending', true, 'admin']],
  );

  // Claiming needs a login, a valid body, and to be the club's Admin or hold its key.
  const anon = apiClient(url);
  assert.equal(
    (await anon.post('/clubs/claim', { slug: 'trr', timeZone: 'America/Denver' })).status,
    401,
  );
  const stranger = await person(server, 'stranger@example.com');
  assert.equal(
    (await stranger.post('/clubs/claim', { slug: 'trr', timeZone: 'Nowhere/Here' })).status,
    400,
  );
  assert.equal((await stranger.post('/clubs/claim', { timeZone: 'UTC' })).status, 400);
  assert.equal((await stranger.post('/clubs/claim', { slug: 'trr', timeZone: 'UTC' })).status, 403);
  assert.equal(
    (await stranger.post('/clubs/claim', { key: 'wrong-key-123', timeZone: 'UTC' })).status,
    404,
  );
  // A club already here holds its key already: it can't be claimed again.
  assert.equal((await stranger.post('/clubs/claim', { key: KEY_C, timeZone: 'UTC' })).status, 404);

  const claimed = await owner.post('/clubs/claim', { slug: 'trr', timeZone: 'America/Denver' });
  assert.equal(claimed.status, 201);
  assert.equal(claimed.body.club.url, 'http://trr.axti.test/');
  assert.match(claimed.body.key, /\S{20,}/);
  assert.equal((await owner.post('/clubs/claim', { slug: 'trr', timeZone: 'UTC' })).status, 403);

  // Live now, but its old events and results stay hidden.
  assert.deepEqual((await tr.get('/events')).body.events, []);
  assert.deepEqual((await tr.get('/reports')).body.reports, []);
  assert.equal((await tr.get('/reports/oldRpt01')).status, 404);
  assert.notEqual((await page(url, 'live.axti.test', '/results/oldRpt01')).status, 302);

  // The opt-in: Admins only, with a valid body.
  const admin = await onClub(url, owner, 'trr');
  // Its old backups came with it.
  const backups = await admin.get('/club/backups');
  assert.deepEqual(
    backups.body.items.map((/** @type {any} */ b) => b.fileName),
    ['axtime-backup_season_20190602-1200.zip'],
  );
  assert.equal((await tr.patch('/club/old-results', { shown: true })).status, 401);
  const strangerOnClub = await onClub(url, stranger, 'trr');
  assert.equal((await strangerOnClub.patch('/club/old-results', { shown: true })).status, 403);
  assert.equal((await admin.patch('/club/old-results', { shown: 'yes' })).status, 400);
  assert.deepEqual((await admin.get('/club/old-results')).body, {
    events: 1,
    reports: 1,
    shown: false,
  });
  const shown = await admin.patch('/club/old-results', { shown: true });
  assert.equal(shown.status, 200);
  assert.equal(shown.body.shown, true);

  const events = (await tr.get('/events')).body.events;
  assert.equal(events.length, 1);
  assert.equal(events[0].date, '2019-06-02');
  const event = await tr.get(`/events/${events[0].pathId}`);
  assert.equal(event.status, 200);
  assert.ok(!JSON.stringify(event.body).includes('@'), 'no email address in the event');
  assert.equal((await tr.get('/reports')).body.reports.length, 1);
  assert.equal((await tr.get('/reports/oldRpt01')).status, 200);

  // Old links now lead to the club.
  assert.deepEqual(await page(url, 'live.axti.test', '/results/oldRpt01'), {
    status: 302,
    location: 'http://trr.axti.test/results/oldRpt01',
    cache: 'no-store',
  });
  assert.deepEqual(await page(url, 'live.axti.test', `/club/${CLUB_A}`), {
    status: 302,
    location: 'http://trr.axti.test/',
    cache: 'no-store',
  });
  assert.deepEqual(await page(url, 'live.axti.test', `/live/${CLUB_A}/${EVENT}`), {
    status: 302,
    location: `http://trr.axti.test/e/${events[0].pathId}`,
    cache: 'no-store',
  });

  // Hiding them again: off the pages, old links stop leading there, and viewers are let go.
  const socket = connect(url, {
    transports: ['websocket'],
    extraHeaders: { host: 'trr.axti.test' },
    reconnection: false,
    forceNew: true,
  });
  t.after(() => socket.close());
  await new Promise((resolve) => socket.on('connect', () => resolve(null)));
  assert.equal((await socket.timeout(5000).emitWithAck('join', events[0].pathId)).ok, true);
  const told = new Promise((resolve) => socket.on('update', (u) => resolve(u)));
  await admin.patch('/club/old-results', { shown: false });
  assert.equal(/** @type {any} */ (await told).removed, true);
  assert.deepEqual((await tr.get('/events')).body.events, []);
  assert.notEqual((await page(url, 'live.axti.test', `/club/${CLUB_A}`)).status, 302);
});

test('merging an old club into its new registration keeps its old links', async (t) => {
  const server = await setup(t);
  const { url, db } = server;
  const boss = await person(server, 'boss@example.com');
  usersRepo(db).setSiteAdmin(
    /** @type {any} */ (usersRepo(db).getByEmail('boss@example.com')).id,
    true,
  );
  const kept = addClub(db, 'newtrr');
  server.running.app.locals.directory.refresh();
  const merged = await boss.post('/admin/clubs/trr/merge', { into: 'newtrr', confirm: 'trr' });
  assert.equal(merged.status, 200);
  // The club kept is live, so the old club's Admin waits to rejoin it rather than joining it.
  const old = /** @type {any} */ (usersRepo(db).getByEmail('old.admin@example.com'));
  const { membershipsRepo } = await import('../../src/db/repos/memberships.js');
  const { rejoinsRepo } = await import('../../src/db/repos/rejoins.js');
  assert.equal(membershipsRepo(db).roleOf(kept.club.id, old.id), null);
  assert.deepEqual(
    rejoinsRepo(db)
      .listForUser(old.id)
      .map((c) => c.slug),
    ['newtrr'],
  );
  oldSiteRepo(db).setOldResultsShown(kept.club.id, true);
  assert.deepEqual(await page(url, 'live.axti.test', `/club/${CLUB_A}`), {
    status: 302,
    location: 'http://newtrr.axti.test/',
    cache: 'no-store',
  });
});

test('a dry run leaves the live database as it was', async (t) => {
  const dataDir = tempDir(t);
  const dir = makeDump(t);
  const out = /** @type {string[]} */ ([]);
  const env = { RMLIVE_DATA_DIR: dataDir };
  assert.equal(await main([dir, '--dry-run'], { env, out: (s) => out.push(s) }), 0);
  assert.equal(existsSync(path.join(dataDir, 'rmlive.db')), false);
  assert.ok(out.some((line) => line.startsWith('Clubs: 3 added')));
  assert.equal(out.at(-1), 'Dry run: nothing was changed.');
});

test('anyone with the old cloud key can claim a club nobody has', async (t) => {
  const server = await setup(t);
  const pat = await person(server, 'pat@example.com');
  const res = await pat.post('/clubs/claim', {
    key: ` ${KEY_B} `,
    timeZone: 'America/Los_Angeles',
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.club.slug, 'bax');
  const mine = await pat.get('/my/clubs');
  assert.deepEqual(
    mine.body.clubs.map((/** @type {any} */ c) => [c.slug, c.status, c.role]),
    [['bax', 'active', 'admin']],
  );
  assert.equal((await apiClient(server.url, { host: 'bax.axti.test' }).get('/events')).status, 200);
});

test('registering a club from the old site suggests claiming it', async (t) => {
  const server = await setup(t);
  const pat = await person(server, 'pat@example.com');
  const club = {
    name: 'Basin Autocross',
    shortName: 'BAX2',
    slug: 'basin',
    timeZone: 'America/Los_Angeles',
  };
  const res = await pat.post('/clubs', club);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.fields.claim, 'bax');
  const anyway = await pat.post('/clubs', { ...club, confirmDifferent: true });
  assert.equal(anyway.status, 202);
});

test('an old account is taken back by email and lands on the claim page', async (t) => {
  const { url, sent } = await setup(t);
  const anon = apiClient(url);
  assert.equal((await anon.post('/auth/claim-account', { email: 'not an email' })).status, 400);
  assert.equal((await anon.post('/auth/claim-account', {})).status, 400);

  // The answer is the same for an address with no account, and nothing is sent to it.
  const before = sent.length;
  const none = await anon.post('/auth/claim-account', { email: 'nobody@example.com' });
  assert.equal(none.status, 202);
  assert.deepEqual(none.body, { ok: true });
  const email = 'old.admin@example.com';
  const res = await anon.post('/auth/claim-account', { email: 'Old.Admin@Example.com' });
  assert.equal(res.status, 202);
  assert.deepEqual(res.body, { ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  const mails = sent.slice(before);
  assert.deepEqual(
    mails.map((m) => m.to),
    [email],
  );
  assert.equal(mails[0].subject, 'Claim your account from the old live.axti.me');
  assert.match(mails[0].text, /Waiting for you: Tri Rivers Region,/);
  assert.match(mails[0].text, /\/reset-password\?token=[A-Za-z0-9_-]{43}&next=%2Fclaim/);

  // The link is a password reset: it sets the password and proves the address.
  const owner = apiClient(url);
  const reset = await owner.post('/auth/password-reset/confirm', {
    token: tokenFromMail(sent, email, '/reset-password'),
    password: PASSWORD,
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.user.emailVerified, true);
});

test('claiming checks the club first, then takes its new address and the opt-in', async (t) => {
  const server = await setup(t);
  const { url, sent } = server;
  const email = 'old.admin@example.com';
  const owner = apiClient(url);
  await owner.post('/auth/claim-account', { email });
  await new Promise((resolve) => setImmediate(resolve));
  await owner.post('/auth/password-reset/confirm', {
    token: tokenFromMail(sent, email, '/reset-password'),
    password: PASSWORD,
  });

  // The check: logged in, a valid body, and someone who could claim the club.
  assert.equal((await apiClient(url).post('/clubs/claim/check', { slug: 'trr' })).status, 401);
  const stranger = await person(server, 'stranger@example.com');
  assert.equal((await stranger.post('/clubs/claim/check', {})).status, 400);
  assert.equal((await stranger.post('/clubs/claim/check', { slug: 'trr' })).status, 403);
  assert.equal((await stranger.post('/clubs/claim/check', { key: 'wrong-key-123' })).status, 404);
  const byKey = await stranger.post('/clubs/claim/check', { key: KEY_B });
  assert.equal(byKey.status, 200);
  assert.equal(byKey.body.club.slug, 'bax');
  // A backup the backup import already gave the waiting club (it held the old cloud key) counts
  // too, as it comes with the claim.
  const { oldBackupsRepo } = await import('../../src/db/repos/oldBackups.js');
  const given = oldBackupsRepo(server.db).insert({
    id: 'oldbk0002',
    keyHash: 'a'.repeat(64),
    oldClubId: CLUB_A,
    clubName: 'Tri Rivers Region',
    label: 'later',
    fileName: 'axtime-backup_later_2019-07-01-12-00-00.zip',
    size: 10,
    sha256: 'd'.repeat(64),
    storageKey: 'old-backups/given.zip.rmlb',
    madeAt: Date.UTC(2019, 6, 1, 12),
  });
  const trr = /** @type {any} */ (clubsRepo(server.db).getBySlug('trr'));
  oldBackupsRepo(server.db).markClaimed(given.id, trr.id);
  const check = await owner.post('/clubs/claim/check', { slug: 'trr' });
  assert.equal(check.status, 200);
  assert.deepEqual(check.body, {
    club: { slug: 'trr', name: 'Tri Rivers Region', url: 'http://trr.axti.test/' },
    events: 1,
    reports: 1,
    backups: 2,
  });

  // A new address must be free, not reserved, and the right shape; the opt-in a yes or no.
  const claim = (/** @type {object} */ extra) =>
    owner.post('/clubs/claim', { slug: 'trr', timeZone: 'America/Denver', ...extra });
  assert.equal((await claim({ address: 'Not An Address!' })).status, 400);
  assert.equal((await claim({ showOldResults: 'yes' })).status, 400);
  const reserved = await claim({ address: 'www' });
  assert.equal(reserved.status, 409);
  assert.equal(reserved.body.error.fields.address, 'That address is reserved');
  const taken = await claim({ address: 'coast' });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.fields.address, 'Another club uses that address');
  // Refused claims changed nothing.
  assert.equal(/** @type {any} */ (clubsRepo(server.db).getBySlug('trr')).unclaimed, true);

  const claimed = await claim({ address: 'tri-rivers', showOldResults: true });
  assert.equal(claimed.status, 201);
  assert.equal(claimed.body.club.url, 'http://tri-rivers.axti.test/');
  assert.equal(claimed.body.oldResultsShown, true);
  assert.equal(clubsRepo(server.db).getBySlug('trr'), null);

  // Live at its new address, with its old results shown because its Admin chose that.
  const tr = apiClient(url, { host: 'tri-rivers.axti.test' });
  assert.equal((await tr.get('/events')).body.events.length, 1);
  assert.equal((await tr.get('/reports')).body.reports.length, 1);
  assert.deepEqual(await page(url, 'live.axti.test', `/club/${CLUB_A}`), {
    status: 302,
    location: 'http://tri-rivers.axti.test/',
    cache: 'no-store',
  });
  const admin = await onClub(url, owner, 'tri-rivers');
  const history = (await admin.get('/club/audit')).body.entries.map(
    (/** @type {any} */ e) => e.action,
  );
  assert.ok(history.includes('old_results.shown'));
  assert.ok(history.includes('club.claimed'));
});

test('a claim without the opt-in keeps the old results hidden', async (t) => {
  const server = await setup(t);
  const pat = await person(server, 'pat@example.com');
  const res = await pat.post('/clubs/claim', {
    key: KEY_B,
    timeZone: 'UTC',
    address: 'bax',
    showOldResults: false,
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.oldResultsShown, false);
  assert.equal(/** @type {any} */ (clubsRepo(server.db).getBySlug('bax')).oldResultsShown, false);
});

test('checks and claims are limited per address, whichever way', async (t) => {
  const server = await setup(t);
  const pat = await person(server, 'pat@example.com');
  let last = 0;
  for (let i = 0; i < 61; i++)
    last = (await pat.post('/clubs/claim/check', { slug: 'trr' })).status;
  assert.equal(last, 429);
  assert.equal((await pat.post('/clubs/claim', { slug: 'trr', timeZone: 'UTC' })).status, 429);
});

/**
 * Give club A (trr) an old cloud key, so someone new can claim it while its old Admin's account
 * still waits.
 * @param {import('../../src/db/sqlite.js').Db} db
 */
async function keyForTrr(db) {
  const { clubKeysRepo } = await import('../../src/db/repos/clubKeys.js');
  const { hashClubKey } = await import('../../src/clubs/keys.js');
  const key = 'old-cloud-key-of-club-a-0001';
  clubKeysRepo(db).replace({
    clubId: /** @type {any} */ (clubsRepo(db).getBySlug('trr')).id,
    kind: 'rm2-legacy',
    keyHash: hashClubKey(key),
    prefix: key.slice(0, 6),
    createdBy: null,
  });
  return key;
}

/** Take back the old Admin's account by email. @param {{ url: string, sent: any[] }} server */
async function oldAdmin({ url, sent }) {
  const email = 'old.admin@example.com';
  const api = apiClient(url);
  await api.post('/auth/claim-account', { email });
  await new Promise((resolve) => setImmediate(resolve));
  const reset = await api.post('/auth/password-reset/confirm', {
    token: tokenFromMail(sent, email, '/reset-password'),
    password: PASSWORD,
  });
  assert.equal(reset.status, 200);
  return { api, userId: Number(reset.body.user.id), email };
}

test('an old Admin of a club someone else claimed asks to rejoin, and its Admins decide', async (t) => {
  const server = await setup(t);
  const { url, sent, db } = server;
  const key = await keyForTrr(db);
  const pat = await person(server, 'pat@example.com');
  assert.equal((await pat.post('/clubs/claim', { key, timeZone: 'UTC' })).status, 201);

  // The old Admin is no longer one of the club's people: they wait to rejoin.
  const patOnTrr = await onClub(url, pat, 'trr');
  const people = await patOnTrr.get('/club/people');
  assert.deepEqual(
    people.body.people.map((/** @type {any} */ p) => [p.email, p.role]),
    [['pat@example.com', 'admin']],
  );
  assert.deepEqual(people.body.rejoins, []);

  // Their claim email says the club is back already, and the claim page lists it to rejoin.
  const before = sent.length;
  const old = await oldAdmin(server);
  assert.match(sent[before].text, /Already back: Tri Rivers Region\./);
  assert.doesNotMatch(sent[before].text, /Waiting for you/);
  assert.deepEqual((await old.api.get('/my/clubs')).body.clubs, []);
  assert.deepEqual((await old.api.get('/clubs/rejoin')).body.clubs, [
    {
      slug: 'trr',
      name: 'Tri Rivers Region',
      role: 'admin',
      asked: false,
      url: 'http://trr.axti.test/',
    },
  ]);
  const oldOnTrr = await onClub(url, old.api, 'trr');
  assert.equal((await oldOnTrr.get('/club/membership')).body.role, null);
  assert.equal((await oldOnTrr.get('/club/people')).status, 403);

  // Asking: logged in, a valid body, and a club they may rejoin.
  assert.equal((await apiClient(url).get('/clubs/rejoin')).status, 401);
  assert.equal((await apiClient(url).post('/clubs/rejoin', { slug: 'trr' })).status, 401);
  assert.equal((await old.api.post('/clubs/rejoin', {})).status, 400);
  assert.equal((await old.api.post('/clubs/rejoin', { slug: 'Not A Slug!' })).status, 400);
  assert.equal((await old.api.post('/clubs/rejoin', { slug: 'coast' })).status, 404);
  const stranger = await person(server, 'stranger@example.com');
  assert.equal((await stranger.post('/clubs/rejoin', { slug: 'trr' })).status, 404);
  assert.deepEqual((await stranger.get('/clubs/rejoin')).body.clubs, []);

  const asked = sent.length;
  const ask = await old.api.post('/clubs/rejoin', { slug: 'trr' });
  assert.equal(ask.status, 200);
  assert.deepEqual(ask.body, { asked: true });
  const toAdmins = sent.slice(asked);
  assert.deepEqual(
    toAdmins.map((m) => [m.to, m.subject]),
    [['pat@example.com', 'Tri Rivers Region: Old Admin asks to rejoin']],
  );
  assert.match(toAdmins[0].text, /was an Admin of Tri Rivers Region on the old live\.axti\.me/);
  assert.match(toAdmins[0].text, /http:\/\/trr\.axti\.test\/admin/);
  // Asking again tells nobody again.
  assert.equal((await old.api.post('/clubs/rejoin', { slug: 'trr' })).status, 200);
  assert.equal(sent.length, asked + 1);
  assert.equal((await old.api.get('/clubs/rejoin')).body.clubs[0].asked, true);

  // The club's Admins see the request; only an Admin answers it, with a valid role.
  const listed = (await patOnTrr.get('/club/people')).body.rejoins;
  assert.deepEqual(
    listed.map((/** @type {any} */ r) => [r.userId, r.name, r.email, r.oldRole]),
    [[old.userId, 'Old Admin', old.email, 'admin']],
  );
  assert.equal((await oldOnTrr.post(`/club/rejoins/${old.userId}`, { role: 'admin' })).status, 403);
  assert.equal(
    (
      await apiClient(url, { host: 'trr.axti.test' }).post(`/club/rejoins/${old.userId}`, {
        role: 'admin',
      })
    ).status,
    401,
  );
  assert.equal((await patOnTrr.post(`/club/rejoins/${old.userId}`, { role: 'owner' })).status, 400);
  assert.equal((await patOnTrr.post('/club/rejoins/abc', { role: 'admin' })).status, 400);
  const strangerId = /** @type {any} */ (usersRepo(db).getByEmail('stranger@example.com')).id;
  assert.equal((await patOnTrr.post(`/club/rejoins/${strangerId}`, { role: 'admin' })).status, 404);

  const answered = sent.length;
  const letIn = await patOnTrr.post(`/club/rejoins/${old.userId}`, { role: 'manager' });
  assert.equal(letIn.status, 200);
  assert.deepEqual(
    (await patOnTrr.get('/club/people')).body.people.map((/** @type {any} */ p) => [
      p.email,
      p.role,
    ]),
    [
      ['pat@example.com', 'admin'],
      [old.email, 'manager'],
    ],
  );
  const mails = sent.slice(answered).map((m) => [m.to, m.subject]);
  assert.ok(mails.some(([to, s]) => to === old.email && s === "You're back in Tri Rivers Region"));
  assert.ok(mails.some(([to, s]) => to === 'pat@example.com' && /rejoined as Manager/.test(s)));
  assert.equal((await oldOnTrr.get('/club/membership')).body.role, 'manager');
  assert.deepEqual((await old.api.get('/clubs/rejoin')).body.clubs, []);
  // Answered once: there is nothing left to answer.
  assert.equal((await patOnTrr.post(`/club/rejoins/${old.userId}`, { role: 'admin' })).status, 404);
});

test('a club’s Admins can decline a request to rejoin, and it can’t be made again', async (t) => {
  const server = await setup(t);
  const { url, sent, db } = server;
  const key = await keyForTrr(db);
  const pat = await person(server, 'pat@example.com');
  await pat.post('/clubs/claim', { key, timeZone: 'UTC' });
  const old = await oldAdmin(server);
  await old.api.post('/clubs/rejoin', { slug: 'trr' });
  const patOnTrr = await onClub(url, pat, 'trr');
  const oldOnTrr = await onClub(url, old.api, 'trr');

  assert.equal((await oldOnTrr.del(`/club/rejoins/${old.userId}`)).status, 403);
  assert.equal((await patOnTrr.del('/club/rejoins/0')).status, 400);
  const before = sent.length;
  assert.equal((await patOnTrr.del(`/club/rejoins/${old.userId}`)).status, 204);
  assert.deepEqual(
    sent.slice(before).map((m) => m.to),
    [old.email],
  );
  assert.match(sent[before].text, /didn't let you rejoin/);
  assert.deepEqual((await patOnTrr.get('/club/people')).body.rejoins, []);
  assert.equal((await oldOnTrr.get('/club/membership')).body.role, null);
  assert.deepEqual((await old.api.get('/clubs/rejoin')).body.clubs, []);
  assert.equal((await old.api.post('/clubs/rejoin', { slug: 'trr' })).status, 404);
  assert.equal((await patOnTrr.del(`/club/rejoins/${old.userId}`)).status, 404);
  // Running the import again doesn't bring the request back.
  await importOldSite({ db, storage: server.storage, dir: server.dir });
  assert.deepEqual((await old.api.get('/clubs/rejoin')).body.clubs, []);
  assert.equal((await old.api.post('/clubs/rejoin', { slug: 'trr' })).status, 404);
  const audit = (await patOnTrr.get('/club/audit')).body.entries.map(
    (/** @type {any} */ e) => e.action,
  );
  assert.ok(audit.includes('rejoin.asked'));
  assert.ok(audit.includes('rejoin.declined'));
});

test('an invitation also brings back someone waiting to rejoin', async (t) => {
  const server = await setup(t);
  const { url, sent, db } = server;
  const key = await keyForTrr(db);
  const pat = await person(server, 'pat@example.com');
  await pat.post('/clubs/claim', { key, timeZone: 'UTC' });
  const old = await oldAdmin(server);
  await old.api.post('/clubs/rejoin', { slug: 'trr' });
  const patOnTrr = await onClub(url, pat, 'trr');
  assert.equal(
    (await patOnTrr.post('/club/invitations', { email: old.email, role: 'admin' })).status,
    201,
  );
  const oldOnTrr = await onClub(url, old.api, 'trr');
  const invite = sent.findLast((m) => m.to === old.email && /\/invite#/.test(m.text));
  const token = /\/invite#([A-Za-z0-9_-]+)/.exec(invite.text)?.[1];
  const accept = await oldOnTrr.post('/club/invitations/accept', { token });
  assert.equal(accept.status, 200);
  assert.deepEqual((await patOnTrr.get('/club/people')).body.rejoins, []);
  assert.deepEqual((await old.api.get('/clubs/rejoin')).body.clubs, []);
});

test('importing again after a claim leaves the old Admins waiting, not back in', async (t) => {
  const server = await setup(t);
  const { db, storage, dir } = server;
  const key = await keyForTrr(db);
  const pat = await person(server, 'pat@example.com');
  await pat.post('/clubs/claim', { key, timeZone: 'UTC' });
  const again = await importOldSite({ db, storage, dir });
  assert.equal(again.users.memberships, 0);
  assert.equal(again.users.waiting, 0);
  const trr = /** @type {any} */ (clubsRepo(db).getBySlug('trr'));
  const old = /** @type {any} */ (usersRepo(db).getByEmail('old.admin@example.com'));
  const { membershipsRepo } = await import('../../src/db/repos/memberships.js');
  const { rejoinsRepo } = await import('../../src/db/repos/rejoins.js');
  assert.equal(membershipsRepo(db).roleOf(trr.id, old.id), null);
  assert.equal(rejoinsRepo(db).has(trr.id, old.id), true);
});
