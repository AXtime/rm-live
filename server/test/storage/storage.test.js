// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileRemovalsRepo } from '../../src/db/repos/fileRemovals.js';
import { removePendingFiles, whileUploading } from '../../src/storage/removals.js';
import {
  checkKey,
  createPhotoStorage,
  createStorage,
  diskStorage,
} from '../../src/storage/storage.js';
import { testDb } from '../helpers/db.js';

test('disk storage keeps, replaces and removes files by key', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'rmlive-files-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = diskStorage(root);
  assert.equal(await files.get('reports/1/a.html.gz'), null);
  await files.put('reports/1/a.html.gz', Buffer.from('one'));
  await files.put('reports/1/a.html.gz', Buffer.from('two'));
  assert.equal((await files.get('reports/1/a.html.gz'))?.toString(), 'two');
  assert.deepEqual(
    readdirSync(path.join(root, 'reports', '1')),
    ['a.html.gz'],
    'no temp files left',
  );
  await files.remove('reports/1/a.html.gz');
  await files.remove('reports/1/a.html.gz');
  assert.equal(await files.get('reports/1/a.html.gz'), null);
});

test('keys can’t leave the storage folder', async () => {
  for (const bad of [
    '../x',
    '/etc/passwd',
    'a/../b',
    'a//b',
    '',
    'a\\b',
    'a/.hidden',
    'x'.repeat(301),
  ]) {
    assert.throws(() => checkKey(bad), /Invalid storage key/, bad);
  }
  checkKey('backups/12/2027-04-11_x.axtbak');
  const files = diskStorage(tmpdir());
  await assert.rejects(files.get('../secret'), /Invalid storage key/);
});

test('the config picks disk or a bucket', () => {
  const disk = createStorage({
    storage: 'disk',
    storageBucket: '',
    storageRegion: 'us-west-2',
    storageEndpoint: '',
    dataDir: tmpdir(),
  });
  assert.equal(typeof disk.put, 'function');
  const s3 = createStorage({
    storage: 's3',
    storageBucket: 'rmlive-files',
    storageRegion: 'auto',
    storageEndpoint: 'https://example.r2.cloudflarestorage.com',
    dataDir: tmpdir(),
  });
  assert.equal(typeof s3.get, 'function', 'made without contacting the bucket');
});

test('photo storage: its own folder or bucket, and off without a bucket and address (L18)', () => {
  const base = { storageRegion: 'auto', storageEndpoint: '', dataDir: '/data' };
  const disk = createPhotoStorage({ ...base, storage: 'disk', photosBucket: '', photosUrl: '' });
  assert.equal(disk?.servedHere, true);
  assert.equal(disk?.url('p/ab.jpg'), '/photo-files/p/ab.jpg');
  assert.equal(
    createPhotoStorage({ ...base, storage: 's3', photosBucket: 'photos', photosUrl: '' }),
    null,
  );
  const s3 = createPhotoStorage({
    ...base,
    storage: 's3',
    photosBucket: 'photos',
    photosUrl: 'https://photos.axti.me',
  });
  assert.equal(s3?.servedHere, false);
  assert.equal(s3?.url('p/ab.jpg'), 'https://photos.axti.me/p/ab.jpg');
});

test('queued removals of photo files go to the photo storage; without one they wait', async (t) => {
  const db = testDb(t);
  fileRemovalsRepo(db).add(['reports/1/a.html.gz', 'p/0123.jpg']);
  /** @type {string[]} */
  const main = [];
  /** @type {string[]} */
  const photos = [];
  const store = (/** @type {string[]} */ into) =>
    /** @type {any} */ ({ remove: async (/** @type {string} */ key) => into.push(key) });
  const log = /** @type {any} */ ({ warn() {} });
  assert.deepEqual(await removePendingFiles({ db, storage: store(main), log }), {
    removed: 1,
    failed: 1,
  });
  assert.deepEqual(main, ['reports/1/a.html.gz']);
  assert.deepEqual(
    await removePendingFiles({ db, storage: store(main), photoFiles: store(photos), log }),
    { removed: 1, failed: 0 },
  );
  assert.deepEqual(photos, ['p/0123.jpg']);
  // Many photo files waiting don't hold up the others.
  fileRemovalsRepo(db).add([...Array.from({ length: 1001 }, (_, i) => `p/${i}.jpg`), 'b/1.gz']);
  await removePendingFiles({ db, storage: store(main), log });
  assert.deepEqual(main, ['reports/1/a.html.gz', 'b/1.gz']);
});

test('a file queued while it uploads is left alone until the upload ends', async (t) => {
  const db = testDb(t);
  /** @type {string[]} */
  const removed = [];
  const storage = /** @type {any} */ ({
    remove: async (/** @type {string} */ k) => removed.push(k),
  });
  const log = /** @type {any} */ ({ warn() {} });
  fileRemovalsRepo(db).add(['photo-backups/1/a.bin']);
  await whileUploading('photo-backups/1/a.bin', async () => {
    assert.deepEqual(await removePendingFiles({ db, storage, log }), { removed: 0, failed: 0 });
  });
  assert.deepEqual(removed, []);
  // An upload that never recorded its file (a crash, a failure): the next run removes it.
  await removePendingFiles({ db, storage, log });
  assert.deepEqual(removed, ['photo-backups/1/a.bin']);
});
