// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../../src/cli/importOldBackups.js';
import { tempDir } from '../helpers/tmp.js';
import { rm2Backup } from '../helpers/zip.js';

test('the import command reads a folder, reports, and can run again', async (t) => {
  const dataDir = tempDir(t);
  const bucket = path.join(dataDir, 'bucket', 'club-a');
  mkdirSync(bucket, { recursive: true });
  const name = 'axtime-backup_x_2019-01-01-00-00-00.zip';
  writeFileSync(path.join(bucket, name), rm2Backup({ name, cloudKey: 'old-key-0000000000' }));
  const env = { RMLIVE_DATA_DIR: dataDir };

  /** @type {string[]} */
  let out = [];
  const run = (/** @type {string[]} */ args) =>
    main(args, { env, cwd: dataDir, out: (l) => out.push(l) });

  assert.equal(await run([]), 2);
  assert.match(out.join('\n'), /Usage/);

  out = [];
  assert.equal(await run(['bucket', '--dry-run']), 0);
  assert.match(out.at(-1) ?? '', /^Would import 1 backups/);

  out = [];
  assert.equal(await run(['bucket']), 0);
  assert.match(out.at(-1) ?? '', /^Imported 1 backups .* 0 were imported before/);

  out = [];
  assert.equal(await run(['bucket']), 0);
  assert.match(out.at(-1) ?? '', /^Imported 0 backups .* 1 were imported before/);
  assert.ok(!out.join('\n').includes('old-key-0000000000'));
});
