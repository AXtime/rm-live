// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startServer } from '../src/index.js';
import { tempDir } from './helpers/tmp.js';

test('startServer boots on a free port, migrates the database and stops cleanly', async (t) => {
  const cwd = tempDir(t);
  const running = await startServer({ env: { RMLIVE_PORT: '0' }, cwd, stdout: null });
  try {
    const res = await fetch(`http://127.0.0.1:${running.port}/api/v1/health`);
    assert.equal(res.status, 200);
    const body = /** @type {any} */ (await res.json());
    assert.equal(body.status, 'ok');
    assert.ok(body.db.schemaVersion >= 1);
    assert.ok(existsSync(path.join(cwd, 'data', 'rmlive.db')));
    const log = readFileSync(path.join(cwd, 'data', 'logs', 'rmlive.log'), 'utf8');
    assert.match(log, /There is no site admin/, 'a fresh server says to make one (L17)');
  } finally {
    await running.stop();
  }
});
