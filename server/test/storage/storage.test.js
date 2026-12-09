// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkKey, createStorage, diskStorage } from '../../src/storage/storage.js';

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
