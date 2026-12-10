// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { decrypt } from '../../src/backups/crypto.js';
import { exportDocs, importOldBackups, readOldBackup } from '../../src/backups/oldBackups.js';
import { hashClubKey } from '../../src/clubs/keys.js';
import { backupsRepo } from '../../src/db/repos/backups.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { oldBackupsRepo } from '../../src/db/repos/oldBackups.js';
import { diskStorage } from '../../src/storage/storage.js';
import { testDb } from '../helpers/db.js';
import { addClub } from '../helpers/rm.js';
import { tempDir } from '../helpers/tmp.js';
import { makeZip, rm2Backup } from '../helpers/zip.js';

const KEY_A = 'old-cloud-key-of-club-a-000000001';
const KEY_B = 'old-cloud-key-of-club-b-000000002';
const name = (/** @type {string} */ label, /** @type {string} */ stamp) =>
  `axtime-backup_${label}_${stamp}.zip`;

test('export files are read as an array, one object, or one object per line', () => {
  assert.deepEqual(exportDocs('[{"a":1},{"a":2}]'), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(exportDocs('﻿{"a":1}'), [{ a: 1 }]);
  assert.deepEqual(exportDocs('{"a":1}\n{"a":2}\n'), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(exportDocs('  '), []);
});

test('the cloud key is found on the club, or in the settings', () => {
  const n = name('x', '2019-05-01-10-00-00');
  assert.deepEqual(readOldBackup(rm2Backup({ name: n, cloudKey: KEY_A, clubName: 'Alpha' })), {
    cloudKey: KEY_A,
    clubName: 'Alpha',
  });
  assert.equal(
    readOldBackup(rm2Backup({ name: n, cloudKey: KEY_B, keyIn: 'settings' })).cloudKey,
    KEY_B,
  );
  assert.equal(readOldBackup(rm2Backup({ name: n })).cloudKey, null);
});

function setup(/** @type {import('node:test').TestContext} */ t) {
  const db = testDb(t);
  const root = tempDir(t);
  const storage = diskStorage(path.join(root, 'files'));
  const key = Buffer.alloc(32, 7);
  const dir = path.join(root, 'bucket');
  /** @param {string} folder @param {string} file @param {Buffer} data */
  const put = (folder, file, data) => {
    mkdirSync(path.join(dir, folder), { recursive: true });
    writeFileSync(path.join(dir, folder, file), data);
    return data;
  };
  return { db, root, storage, key, dir, put };
}

test('the importer files each backup under its key, encrypted, and skips what it has', async (t) => {
  const { db, storage, key, dir, put } = setup(t);
  const first = name('Season_end', '2018-10-14-18-30-05');
  const zipA = put('club-a', first, rm2Backup({ name: first, cloudKey: KEY_A, clubName: 'Alpha' }));
  const second = name('June', '2019-06-02-09-00-00');
  put('club-a', second, rm2Backup({ name: second, cloudKey: KEY_A, clubName: 'Alpha' }));
  const noKey = name('old', '2015-01-01-00-00-00');
  put('club-c', noKey, rm2Backup({ name: noKey, clubName: 'Gamma' }));
  put('club-c', 'notes.zip', Buffer.from('PK\x03\x04'));
  put('club-c', name('broken', '2016-01-01-00-00-00'), Buffer.from('PK\x03\x04 cut short'));
  put('club-c', name('empty', '2016-02-01-00-00-00'), makeZip({ 'readme.txt': 'hi' }));
  // A file that can't be read is skipped, and the rest still import.
  const canLock = process.platform !== 'win32' && process.getuid?.() !== 0;
  if (canLock) {
    put('club-c', name('locked', '2016-03-01-00-00-00'), Buffer.from('x'));
    chmodSync(path.join(dir, 'club-c', name('locked', '2016-03-01-00-00-00')), 0);
  }

  const dry = await importOldBackups({ db, storage, key, dir, dryRun: true });
  assert.equal(dry.imported, 3);
  assert.deepEqual(oldBackupsRepo(db).unclaimedGroups(), [], 'a dry run stores nothing');

  /** @type {string[]} */
  const lines = [];
  const summary = await importOldBackups({ db, storage, key, dir, report: (l) => lines.push(l) });
  assert.equal(summary.imported, 3);
  assert.equal(summary.withoutKey, 1);
  assert.equal(summary.attached, 0);
  assert.deepEqual(summary.skipped.map((s) => s.file).sort(), [
    'club-c/axtime-backup_broken_2016-01-01-00-00-00.zip',
    'club-c/axtime-backup_empty_2016-02-01-00-00-00.zip',
    ...(canLock ? ['club-c/axtime-backup_locked_2016-03-01-00-00-00.zip'] : []),
    'club-c/notes.zip',
  ]);
  assert.equal(lines.length, 3);
  assert.ok(
    lines.every((l) => !l.includes(KEY_A)),
    'keys are never printed',
  );

  const rows = oldBackupsRepo(db).unclaimedByKey(hashClubKey(KEY_A));
  assert.deepEqual(
    rows.map((r) => [r.fileName, r.label, r.oldClubId, r.clubName]),
    [
      [first, 'Season_end', 'club-a', 'Alpha'],
      [second, 'June', 'club-a', 'Alpha'],
    ],
  );
  assert.equal(rows[0].madeAt, Date.UTC(2018, 9, 14, 18, 30, 5));
  const stored = await storage.get(rows[0].storageKey);
  assert.ok(stored);
  assert.equal(stored.subarray(0, 5).toString(), 'RMLB1');
  assert.deepEqual(decrypt(key, stored), zipA);

  assert.deepEqual(
    oldBackupsRepo(db)
      .unclaimedGroups()
      .map((g) => [g.oldClubId, g.clubName, g.hasKey, g.count]),
    [
      ['club-a', 'Alpha', true, 2],
      ['club-c', 'Gamma', false, 1],
    ],
  );

  // The key itself is never stored.
  assert.equal(
    JSON.stringify(db.prepare('SELECT * FROM old_backups').all()).includes(KEY_A),
    false,
  );

  const again = await importOldBackups({ db, storage, key, dir });
  assert.deepEqual([again.imported, again.already], [0, 3]);
});

test('a backup whose key a club has already claimed goes straight to that club', async (t) => {
  const { db, storage, key, dir, put } = setup(t);
  const { club } = addClub(db, 'nwr');
  clubKeysRepo(db).replace({
    clubId: club.id,
    kind: 'rm2-legacy',
    keyHash: hashClubKey(KEY_B),
    prefix: KEY_B.slice(0, 6),
    createdBy: null,
  });
  const n = name('Late', '2020-03-01-12-00-00');
  put('club-b', n, rm2Backup({ name: n, cloudKey: KEY_B }));
  const summary = await importOldBackups({ db, storage, key, dir });
  assert.equal(summary.attached, 1);
  const [b] = backupsRepo(db).list(club.id);
  assert.equal(b.fileName, n);
  assert.equal(b.format, 'rm2');
  assert.equal(b.createdAt, Date.UTC(2020, 2, 1, 12));
  assert.deepEqual(oldBackupsRepo(db).unclaimedGroups(), []);
});
