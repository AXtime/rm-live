// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { run } from '../../src/cli/db.js';
import { migrate } from '../../src/db/migrate.js';
import { nightlyRunsRepo } from '../../src/db/repos/nightlyRuns.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { openDatabase } from '../../src/db/sqlite.js';
import { createMailer } from '../../src/mail/mailer.js';
import { dbBackupKey, expiredBackups, fetchDatabaseBackup } from '../../src/ops/dbBackup.js';
import { everyDayAt, runNightly } from '../../src/ops/nightly.js';
import { diskStorage } from '../../src/storage/storage.js';
import { memoryLogger } from '../helpers/log.js';
import { tempDir } from '../helpers/tmp.js';

// The night's jobs (L10): a copy of the database in file storage, and the certificate check.

const KEY = Buffer.alloc(32, 7);
const DAY = 24 * 60 * 60 * 1000;

function setup(/** @type {import('node:test').TestContext} */ t) {
  const dir = tempDir(t);
  const db = openDatabase(path.join(dir, 'rmlive.db'));
  t.after(() => db.close());
  const log = memoryLogger();
  migrate(db, { log });
  const boss = usersRepo(db).insert({
    email: 'boss@example.com',
    name: 'Boss',
    passwordHash: 'x',
    emailVerifiedAt: 1,
    isSiteAdmin: true,
  });
  const storage = diskStorage(path.join(dir, 'files'));
  const mailer = createMailer({
    transport: 'memory',
    from: 'x <x@example.com>',
    dataDir: dir,
    log,
  });
  return { dir, db, log, boss, storage, mailer };
}

test('copies the database, encrypted, and reads it back', async (t) => {
  const { dir, db, log, storage, mailer } = setup(t);
  const clock = () => Date.UTC(2027, 3, 11, 10);
  const problems = await runNightly({
    db,
    storage,
    key: KEY,
    dataDir: dir,
    mailer,
    log,
    certHost: null,
    clock,
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(mailer.sent, []);

  const stored = await storage.get(dbBackupKey('2027-04-11'));
  assert.ok(stored);
  assert.equal(stored.includes(Buffer.from('SQLite format 3')), false, 'encrypted');
  const copy = await fetchDatabaseBackup({ storage, key: KEY }, '2027-04-11');
  assert.ok(copy);
  const file = path.join(dir, 'restored.db');
  writeFileSync(file, copy);
  const restored = new DatabaseSync(file, { readOnly: true });
  t.after(() => restored.close());
  assert.equal(restored.prepare('SELECT email FROM users').get()?.email, 'boss@example.com');
  assert.equal(await fetchDatabaseBackup({ storage, key: KEY }, '2027-04-12'), null);
});

test('warns every night while there is no site admin to tell (L17)', async (t) => {
  const { dir, db, log, boss, storage, mailer } = setup(t);
  const night = () =>
    runNightly({ db, storage, key: KEY, dataDir: dir, mailer, log, certHost: null });
  await night();
  assert.equal(
    log.lines.some((l) => l.includes('There is no site admin')),
    false,
  );
  usersRepo(db).setSiteAdmin(boss.id, false);
  await night();
  assert.equal(
    log.lines.some((l) => l.includes('There is no site admin')),
    true,
  );
});

test('each night is recorded for the Overview, failures too (L23)', async (t) => {
  const { dir, db, log, storage, mailer } = setup(t);
  let now = Date.UTC(2027, 3, 11, 10);
  const clock = () => now;
  await runNightly({ db, storage, key: KEY, dataDir: dir, mailer, log, certHost: null, clock });
  const ok = nightlyRunsRepo(db).last();
  assert.equal(ok?.copyKey, dbBackupKey('2027-04-11'));
  assert.deepEqual(ok?.problems, []);

  now += DAY;
  const broken = { ...storage, put: async () => Promise.reject(new Error('bucket gone')) };
  await runNightly({
    db,
    storage: broken,
    key: KEY,
    dataDir: dir,
    mailer,
    log,
    certHost: null,
    clock,
  });
  const failed = nightlyRunsRepo(db).last();
  assert.equal(failed?.copyKey, null);
  assert.match(failed?.problems[0] ?? '', /bucket gone/);
  assert.equal(nightlyRunsRepo(db).lastCopy()?.startedAt, Date.UTC(2027, 3, 11, 10));
});

test('daily copies are kept 30 days; copies from the 1st of a month a year', () => {
  assert.deepEqual(expiredBackups(new Date(Date.UTC(2027, 3, 11))), [dbBackupKey('2027-03-12')]);
  // 30 days before May 1 is April 1, which is kept; a year-old 1st goes.
  assert.deepEqual(expiredBackups(new Date(Date.UTC(2027, 4, 1))), [dbBackupKey('2026-05-01')]);
  assert.deepEqual(expiredBackups(new Date(Date.UTC(2027, 4, 31))), []);
});

test('a failed copy or a certificate near its end is emailed to site admins', async (t) => {
  const { dir, db, log, mailer } = setup(t);
  const now = Date.UTC(2027, 3, 11, 10);
  const broken = /** @type {any} */ ({
    put: async () => {
      throw new Error('bucket unreachable');
    },
    remove: async () => {},
  });
  const problems = await runNightly({
    db,
    storage: broken,
    key: KEY,
    dataDir: dir,
    mailer,
    log,
    certHost: 'live.axti.test',
    expiry: async () => new Date(now + 5 * DAY),
    clock: () => now,
  });
  assert.equal(problems.length, 2);
  assert.match(problems[0], /bucket unreachable/);
  assert.match(problems[1], /expires in 5 days/);
  assert.equal(mailer.sent?.length, 1);
  assert.equal(mailer.sent?.[0].to, 'boss@example.com');

  const fine = await runNightly({
    db,
    storage: diskStorage(path.join(dir, 'files')),
    key: KEY,
    dataDir: dir,
    mailer,
    log,
    certHost: 'live.axti.test',
    expiry: async () => new Date(now + 60 * DAY),
    clock: () => now,
  });
  assert.deepEqual(fine, []);
});

test('everyDayAt waits until the next hour asked for', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2027, 3, 11, 9, 30) });
  let runs = 0;
  const stop = everyDayAt(10, async () => {
    runs += 1;
  });
  t.mock.timers.tick(29 * 60 * 1000);
  assert.equal(runs, 0);
  t.mock.timers.tick(60 * 1000);
  assert.equal(runs, 1);
  stop();
});

test('npm run db -- backup and fetch', async (t) => {
  const { dir, db } = setup(t);
  db.close();
  const env = { RMLIVE_DATA_DIR: dir };
  /** @type {string[]} */
  const lines = [];
  const out = (/** @type {string} */ s) => lines.push(s);
  assert.equal(await run([], { env, cwd: dir, out }), 2);
  assert.equal(await run(['backup'], { env, cwd: dir, out }), 0);
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, 'copy.db');
  assert.equal(await run(['fetch', day, file], { env, cwd: dir, out }), 0);
  assert.equal(readFileSync(file).subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal(await run(['fetch', day, file], { env, cwd: dir, out }), 1, 'never overwrites');
  assert.equal(
    await run(['fetch', '1999-01-01', path.join(dir, 'x.db')], { env, cwd: dir, out }),
    1,
  );

  // The site-admin commands have their own tests (server/test/cli/siteAdmin.test.js).
  assert.equal(await run(['site-admin', 'boss@example.com'], { env, cwd: dir, out }), 0);
});
