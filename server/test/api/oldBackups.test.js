// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { loadBackupKey } from '../../src/backups/crypto.js';
import { importOldBackups } from '../../src/backups/oldBackups.js';
import { auditRepo } from '../../src/db/repos/audit.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { diskStorage } from '../../src/storage/storage.js';
import { apiClient } from '../helpers/client.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';
import { rm2Backup } from '../helpers/zip.js';

// The old site's RM 2.3 backups (L7): a club claims them with its old cloud key; the site admin
// sees and hands out what nobody has claimed.

const PASSWORD = 'a long test password';
const OLD_KEY = 'old-cloud-key-of-club-a-000000001';
const SEASON_END = 'axtime-backup_Season_end_2018-10-14-18-30-05.zip';
const JUNE = 'axtime-backup_June_2019-06-02-09-00-00.zip';
const NO_KEY = 'axtime-backup_old_2015-01-01-00-00-00.zip';

const clubBody = (/** @type {string} */ slug, /** @type {string} */ name) => ({
  name,
  shortName: slug.toUpperCase(),
  slug,
  website: null,
  nationalBody: 'SCCA',
  timeZone: 'America/Los_Angeles',
});

/**
 * A GET with a chosen Host header, answered as bytes.
 * @param {string} url
 * @param {string} p
 * @param {{ host?: string, cookie?: string | null }} [options]
 * @returns {Promise<{ status: number, bytes: Buffer }>}
 */
function rawGet(url, p, { host = 'live.axti.test', cookie } = {}) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    http
      .get(
        {
          hostname: base.hostname,
          port: base.port,
          path: p,
          headers: { host, ...(cookie ? { cookie } : {}) },
        },
        (res) => {
          /** @type {Buffer[]} */
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, bytes: Buffer.concat(chunks) }),
          );
        },
      )
      .on('error', reject);
  });
}

/**
 * A verified person, signed in on the platform.
 * @param {{ url: string, sent: any[] }} server
 * @param {string} email
 */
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
 * The same person, signed in on a club's site.
 * @param {string} url
 * @param {ReturnType<typeof apiClient>} platform
 * @param {string} slug
 */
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
  // Two old clubs' backups, imported as the CLI does.
  const bucket = path.join(server.dataDir, 'bucket');
  /** @type {[string, string, string | undefined][]} */
  const files = [
    ['club-a', SEASON_END, OLD_KEY],
    ['club-a', JUNE, OLD_KEY],
    ['club-c', NO_KEY, undefined],
  ];
  /** @type {Record<string, Buffer>} */
  const zips = {};
  for (const [folder, name, cloudKey] of files) {
    mkdirSync(path.join(bucket, folder), { recursive: true });
    zips[name] = rm2Backup({ name, cloudKey, clubName: `Old ${folder}` });
    writeFileSync(path.join(bucket, folder, name), zips[name]);
  }
  const runImport = () =>
    importOldBackups({
      db,
      storage: diskStorage(path.join(server.dataDir, 'files')),
      key: loadBackupKey({ backupKey: '', storage: 'disk', dataDir: server.dataDir }),
      dir: bucket,
    });
  await runImport();
  /** Add a zip to the bucket and import again. @param {string} name @param {string} cloudKey */
  const importMore = (name, cloudKey) => {
    writeFileSync(path.join(bucket, 'club-a', name), rm2Backup({ name, cloudKey }));
    return runImport();
  };

  const alex = await person(server, 'alex@example.com');
  assert.equal((await alex.post('/clubs', clubBody('nwr', 'Northwest Region'))).status, 201);
  const sam = await person(server, 'sam@example.com');
  assert.equal((await sam.post('/clubs', clubBody('oreg', 'Oregon Region'))).status, 201);
  const nwr = /** @type {import('../../src/db/repos/clubs.js').Club} */ (
    clubsRepo(db).getBySlug('nwr')
  );
  return { ...server, db, zips, alex, sam, nwr, importMore };
}

test('an Admin claims the old backups with the old key, and RM 2.3 keeps working with it', async (t) => {
  const server = await setup(t);
  const { url, db, zips, alex, sam, nwr } = server;
  const admin = await onClub(url, alex, 'nwr');

  const claimed = await admin.post('/club/backups/claim', { key: ` ${OLD_KEY} ` });
  assert.equal(claimed.status, 200);
  assert.deepEqual(claimed.body, { added: 2, keySet: true });

  // They list with the time RM made them, newest first, and download as they were.
  const list = await admin.get('/club/backups');
  assert.deepEqual(
    list.body.items.map((/** @type {any} */ b) => [b.fileName, b.format, b.createdAt]),
    [
      [JUNE, 'rm2', Date.UTC(2019, 5, 2, 9)],
      [SEASON_END, 'rm2', Date.UTC(2018, 9, 14, 18, 30, 5)],
    ],
  );
  const file = await rawGet(url, `/api/v1/club/backups/${list.body.items[1].id}/file`, {
    host: 'nwr.axti.test',
    cookie: admin.cookie,
  });
  assert.equal(file.status, 200);
  assert.deepEqual(file.bytes, zips[SEASON_END]);

  // A laptop still set up with the old key lists and restores them.
  assert.equal(clubKeysRepo(db).current(nwr.id, 'rm2-legacy')?.prefix, OLD_KEY.slice(0, 6));
  const rm2List = await rawGet(url, `/api/backup/?cloudkey=${OLD_KEY}`);
  assert.deepEqual(
    JSON.parse(rm2List.bytes.toString())
      .map((/** @type {any} */ b) => b.filename)
      .sort(),
    [JUNE, SEASON_END],
  );
  const restored = await rawGet(url, `/api/backup/${JUNE}?cloudkey=${OLD_KEY}`);
  assert.deepEqual(restored.bytes, zips[JUNE]);

  // The key is this club's now: another club can't take it, and claiming again adds nothing.
  const other = await onClub(url, sam, 'oreg');
  assert.equal((await other.post('/club/backups/claim', { key: OLD_KEY })).status, 409);
  assert.deepEqual((await admin.post('/club/backups/claim', { key: OLD_KEY })).body, {
    added: 0,
    keySet: false,
  });
  assert.deepEqual((await other.get('/club/backups')).body.items, [], 'nothing leaks across');

  // Every Admin is told the RM 2.3 key changed, without the key.
  const mail = server.sent.findLast((m) => m.to === 'alex@example.com');
  assert.match(mail?.text ?? '', /old site's backups were brought over/);
  assert.equal(mail?.text.includes(OLD_KEY), false);

  const claims = auditRepo(db)
    .listForClub(nwr.id)
    .filter((/** @type {any} */ e) => e.action === 'backup.claimed')
    .map((/** @type {any} */ e) => e.detail);
  assert.deepEqual(claims, [
    { count: 0, keySet: false },
    { count: 2, keySet: true },
  ]);
  assert.equal(JSON.stringify(auditRepo(db).listForClub(nwr.id)).includes(OLD_KEY), false);
});

test('a club can claim again with its old key after making a new RM 2.3 key', async (t) => {
  const { url, db, alex, nwr, importMore } = await setup(t);
  const admin = await onClub(url, alex, 'nwr');
  assert.equal((await admin.post('/club/backups/claim', { key: OLD_KEY })).status, 200);
  // A new key replaces the old one; a backup made later with the old key arrives unclaimed.
  assert.equal((await admin.post('/club/rm2-key')).status, 201);
  const summary = await importMore('axtime-backup_Late_2020-02-02-02-02-02.zip', OLD_KEY);
  assert.equal(summary.attached, 0);
  const again = await admin.post('/club/backups/claim', { key: OLD_KEY });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { added: 1, keySet: true });
  assert.equal(clubKeysRepo(db).current(nwr.id, 'rm2-legacy')?.prefix, OLD_KEY.slice(0, 6));
});

test('a key a site admin stopped stays stopped when the club claims with it (L25)', async (t) => {
  const { url, db, alex, nwr, importMore } = await setup(t);
  const admin = await onClub(url, alex, 'nwr');
  assert.equal((await admin.post('/club/backups/claim', { key: OLD_KEY })).status, 200);
  // The key leaked: a site admin stops it. A later backup made with it arrives unclaimed.
  assert.equal(clubKeysRepo(db).revoke(nwr.id, 'rm2-legacy'), true);
  const summary = await importMore('axtime-backup_Late_2020-02-02-02-02-02.zip', OLD_KEY);
  assert.equal(summary.attached, 0);
  const again = await admin.post('/club/backups/claim', { key: OLD_KEY });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { added: 1, keySet: false });
  assert.equal(clubKeysRepo(db).current(nwr.id, 'rm2-legacy'), null);
});

test('claiming needs an Admin, a key that looks like one, and a key that matches', async (t) => {
  const server = await setup(t);
  const { url, db, alex, nwr } = server;
  const anon = apiClient(url, { host: 'nwr.axti.test' });
  assert.equal((await anon.post('/club/backups/claim', { key: OLD_KEY })).status, 401);

  // A Manager sees the club's backups but can't claim.
  const pat = await person(server, 'pat@example.com');
  const patId = /** @type {any} */ (usersRepo(db).getByEmail('pat@example.com')).id;
  membershipsRepo(db).upsert(nwr.id, patId, 'manager');
  const manager = await onClub(url, pat, 'nwr');
  assert.equal((await manager.get('/club/backups')).status, 200);
  assert.equal((await manager.post('/club/backups/claim', { key: OLD_KEY })).status, 403);

  const admin = await onClub(url, alex, 'nwr');
  assert.equal((await admin.post('/club/backups/claim', {})).status, 400);
  assert.equal((await admin.post('/club/backups/claim', { key: 'short' })).status, 400);
  assert.equal((await admin.post('/club/backups/claim', { key: 'has a space in it' })).status, 400);
  assert.equal(
    (await admin.post('/club/backups/claim', { key: 'not-the-right-key-at-all' })).status,
    404,
  );
  // Ten tries an hour each (one used above).
  for (let i = 0; i < 9; i++) await admin.post('/club/backups/claim', { key: `wrong-key-${i}-xx` });
  const limited = await admin.post('/club/backups/claim', { key: OLD_KEY });
  assert.equal(limited.status, 429);
  assert.deepEqual((await admin.get('/club/backups')).body.items, []);
});

test('the site admin sees unclaimed backups and can give an old club’s to a club', async (t) => {
  const server = await setup(t);
  const { url, db, alex, nwr } = server;
  assert.equal((await alex.get('/admin/old-backups')).status, 403);
  const boss = await person(server, 'boss@example.com');
  usersRepo(db).setSiteAdmin(
    /** @type {any} */ (usersRepo(db).getByEmail('boss@example.com')).id,
    true,
  );
  const groups = await boss.get('/admin/old-backups');
  assert.equal(groups.status, 200);
  assert.deepEqual(
    groups.body.groups.map((/** @type {any} */ g) => [g.oldClubId, g.clubName, g.hasKey, g.count]),
    [
      ['club-a', 'Old club-a', true, 2],
      ['club-c', 'Old club-c', false, 1],
    ],
  );
  assert.equal(JSON.stringify(groups.body).includes(OLD_KEY), false);

  assert.equal((await boss.post('/admin/old-backups/assign', { oldClubId: 'club-c' })).status, 400);
  const nobody = await boss.post('/admin/old-backups/assign', { oldClubId: 'club-x', slug: 'nwr' });
  assert.equal(nobody.status, 404);
  assert.equal(
    (await alex.post('/admin/old-backups/assign', { oldClubId: 'club-c', slug: 'nwr' })).status,
    403,
  );
  const given = await boss.post('/admin/old-backups/assign', { oldClubId: 'club-c', slug: 'nwr' });
  assert.deepEqual(given.body, { added: 1 });

  const admin = await onClub(url, alex, 'nwr');
  assert.deepEqual(
    (await admin.get('/club/backups')).body.items.map((/** @type {any} */ b) => b.fileName),
    [NO_KEY],
  );
  assert.equal(clubKeysRepo(db).current(nwr.id, 'rm2-legacy'), null, 'no key is set');
  assert.deepEqual(
    (await boss.get('/admin/old-backups')).body.groups.map((/** @type {any} */ g) => g.oldClubId),
    ['club-a'],
  );
});
