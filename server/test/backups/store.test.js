// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { decrypt, encrypt, loadBackupKey } from '../../src/backups/crypto.js';
import { createBackupStore } from '../../src/backups/store.js';
import { backupsRepo } from '../../src/db/repos/backups.js';
import { diskStorage } from '../../src/storage/storage.js';
import { testDb } from '../helpers/db.js';
import { addClub } from '../helpers/rm.js';
import { tempDir } from '../helpers/tmp.js';

test('encryption round-trips, uses a fresh nonce and refuses a changed file', () => {
  const key = Buffer.alloc(32, 1);
  const data = Buffer.from('backup');
  const one = encrypt(key, data);
  assert.deepEqual(decrypt(key, one), data);
  assert.notDeepEqual(encrypt(key, data), one, 'a fresh nonce each time');
  const changed = Buffer.from(one);
  changed[changed.length - 1] ^= 1;
  assert.throws(() => decrypt(key, changed));
  assert.throws(() => decrypt(Buffer.alloc(32, 2), one), 'another key');
  assert.throws(() => decrypt(key, Buffer.from('PK\x03\x04plain zip')));
});

test('without a set key, disk storage makes one readable only by the server', (t) => {
  const dataDir = tempDir(t);
  const key = loadBackupKey({ backupKey: '', storage: 'disk', dataDir });
  assert.equal(key.length, 32);
  assert.deepEqual(loadBackupKey({ backupKey: '', storage: 'disk', dataDir }), key, 'kept');
  if (process.platform !== 'win32') {
    assert.equal(statSync(path.join(dataDir, 'backup.key')).mode & 0o077, 0);
  }
  assert.throws(() => loadBackupKey({ backupKey: '', storage: 's3', dataDir }), /must be set/);
  const set = Buffer.alloc(32, 9).toString('base64');
  assert.deepEqual(loadBackupKey({ backupKey: set, storage: 's3', dataDir }), Buffer.alloc(32, 9));
});

test('a club can’t go over its limits; replacing a backup frees its old size', async (t) => {
  const db = testDb(t);
  const { club } = addClub(db, 'nwr');
  const store = createBackupStore({
    db,
    storage: diskStorage(tempDir(t)),
    key: Buffer.alloc(32, 1),
    limits: { count: 2, bytes: 10 },
  });
  const save = (/** @type {string} */ fileName, /** @type {number} */ size) =>
    store.save({ clubId: club.id, format: 'rm2', label: 'x', fileName, data: Buffer.alloc(size) });
  await save('a.zip', 4);
  await save('b.zip', 4);
  await assert.rejects(save('c.zip', 1), /backup limit/);
  await assert.rejects(save('a.zip', 7), /backup limit/, 'over the bytes');
  await save('a.zip', 6);
  assert.deepEqual(backupsRepo(db).usage(club.id), { count: 2, bytes: 10 });
});
