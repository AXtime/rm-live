// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { auditRepo } from '../../src/db/repos/audit.js';
import { backupsRepo } from '../../src/db/repos/backups.js';
import { fileRemovalsRepo } from '../../src/db/repos/fileRemovals.js';
import { nightlyRunsRepo } from '../../src/db/repos/nightlyRuns.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { apiClient } from '../helpers/client.js';
import { addClub, rm } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// The site admin's Storage tab (L26): space per club and in all, nightly copies, files waiting to
// be removed (and trying them now), and which clubs show results from the old site.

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
  const nwr = addClub(db, 'nwr');
  const big = addClub(db, 'big');
  addClub(db, 'empty');
  return { ...server, db, boss, alex, nwr, big };
}

/** @param {any} db @param {number} clubId @param {string} id @param {number} size */
function backup(db, clubId, id, size) {
  backupsRepo(db).insert({
    id,
    clubId,
    format: 'axtbak',
    label: 'test',
    fileName: `${id}.zip`,
    size,
    sha256: 'a'.repeat(64),
    storageKey: `backups/${id}`,
  });
}

test('the Storage tab shows space per club, copies, removals and old results; others cannot', async (t) => {
  const { url, db, boss, alex, nwr, big } = await setup(t);
  backup(db, nwr.club.id, 'bk0000000001', 100);
  backup(db, big.club.id, 'bk0000000002', 5000);
  backup(db, big.club.id, 'bk0000000003', 1000);
  nightlyRunsRepo(db).add({
    startedAt: db.clock() - 1000,
    finishedAt: db.clock(),
    copyKey: 'db/2027-04-11.sqlite.gz',
    copyBytes: 4096,
    problems: [],
  });
  fileRemovalsRepo(db).add(['reports/gone.html.gz']);
  // An event from the old site, not shown, and one the club hid.
  await rm(url, nwr.key).full(randomUUID(), 1);
  db.prepare('UPDATE events SET imported = 1, hidden = 1').run();

  assert.equal((await apiClient(url).get('/admin/storage')).status, 401);
  assert.equal((await alex.get('/admin/storage')).status, 403);
  assert.equal((await apiClient(url, { host: 'nwr.axti.test' }).get('/admin/storage')).status, 401);
  const res = await boss.get('/admin/storage');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(res.body.totals, {
    backups: 3,
    backupBytes: 6100,
    photoBytes: 0,
    photoBackupBytes: 0,
  });
  // Biggest first, and clubs that use nothing are left out.
  assert.deepEqual(
    res.body.clubs.map((/** @type {any} */ c) => [c.slug, c.backupBytes]),
    [
      ['big', 6000],
      ['nwr', 100],
    ],
  );
  assert.equal(typeof res.body.quotas.photoBytes, 'number');
  assert.equal(res.body.copies.keepDays, 30);
  assert.equal(res.body.copies.runs.length, 1);
  assert.equal(res.body.copies.runs[0].copied, true);
  assert.equal(res.body.copies.runs[0].copyBytes, 4096);
  assert.equal(JSON.stringify(res.body.copies).includes('db/2027'), false);
  assert.equal(res.body.removals.count, 1);
  assert.deepEqual(
    res.body.visibility.map((/** @type {any} */ c) => [
      c.slug,
      c.importedEvents,
      c.hiddenEvents,
      c.oldResultsShown,
    ]),
    [['nwr', 1, 1, false]],
  );
});

test('files waiting to be removed can be tried now; others cannot', async (t) => {
  const { url, db, boss, alex, running } = await setup(t);
  const storage = running.app.locals.storage;
  await storage.put('reports/gone.html.gz', Buffer.from('x'), { contentType: 'application/gzip' });
  fileRemovalsRepo(db).add(['reports/gone.html.gz']);

  assert.equal((await apiClient(url).post('/admin/storage/removals/retry')).status, 401);
  assert.equal((await alex.post('/admin/storage/removals/retry')).status, 403);
  const res = await boss.post('/admin/storage/removals/retry');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { removed: 1, failed: 0, waiting: 0 });
  assert.equal(await storage.get('reports/gone.html.gz'), null);
  assert.ok(
    auditRepo(db)
      .listAll()
      .some((e) => e.action === 'storage.removals_retried'),
  );
});
