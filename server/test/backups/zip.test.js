// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readZipEntry, zipEntries } from '../../src/backups/zip.js';
import { makeZip } from '../helpers/zip.js';

test('reads deflated and stored entries by file name, in any folder', () => {
  for (const store of [false, true]) {
    const zip = makeZip({ 'folder/clubs.json': '[{"name":"A"}]', 'b.txt': 'bee' }, { store });
    assert.deepEqual(
      zipEntries(zip).map((e) => e.name),
      ['folder/clubs.json', 'b.txt'],
    );
    assert.equal(readZipEntry(zip, 'clubs.json')?.toString(), '[{"name":"A"}]');
    assert.equal(readZipEntry(zip, 'b.txt')?.toString(), 'bee');
    assert.equal(readZipEntry(zip, 'missing.json'), null);
  }
});

test('refuses what is not a zip, or a damaged one', () => {
  assert.throws(() => zipEntries(Buffer.from('PK\x03\x04 not really')), /Not a zip/);
  const zip = makeZip({ 'a.json': 'x'.repeat(100) });
  const cut = Buffer.concat([zip.subarray(0, 40), zip.subarray(zip.length - 70)]);
  assert.throws(() => readZipEntry(cut, 'a.json'));
});
