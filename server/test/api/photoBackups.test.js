// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { clubFiles, mergeClubs } from '../../src/db/repos/clubMerge.js';
import { photoBackupsRepo } from '../../src/db/repos/photoBackups.js';
import { addClub } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// Photo backups from RM 3 (L21): originals kept encrypted, only for the club's own key.

const sha = (/** @type {Buffer} */ data) => createHash('sha256').update(data).digest('hex');

/**
 * One request with any body.
 * @param {string} url @param {string} method @param {string} p
 * @param {{ key?: string, body?: Buffer }} [options]
 * @returns {Promise<{ status: number, bytes: Buffer, body: any }>}
 */
function call(url, method, p, { key, body } = {}) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: `/api/v1${p}`,
        method,
        headers: {
          host: 'live.axti.test',
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          ...(body ? { 'content-type': 'image/jpeg', 'content-length': String(body.length) } : {}),
        },
      },
      (res) => {
        /** @type {Buffer[]} */
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const bytes = Buffer.concat(chunks);
          let parsed = null;
          try {
            parsed = JSON.parse(bytes.toString('utf8'));
          } catch {}
          resolve({ status: res.statusCode ?? 0, bytes, body: parsed });
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** Every file under a folder, with its bytes. @param {string} dir @returns {Buffer[]} */
function filesUnder(dir) {
  /** @type {Buffer[]} */
  const out = [];
  for (const name of readdirSync(dir, { recursive: true })) {
    const full = path.join(dir, String(name));
    if (statSync(full).isFile()) out.push(readFileSync(full));
  }
  return out;
}

test('photo backups: sent once, kept encrypted, listed in pages, given back, deleted', async (t) => {
  const { url, running, dataDir } = await startTestServer(t);
  const db = running.db;
  const a = addClub(db, 'nwr');
  const b = addClub(db, 'oreg');
  const original = Buffer.concat([Buffer.from('original photo '), Buffer.alloc(5000, 7)]);
  const put = (/** @type {string} */ key, /** @type {Buffer} */ data, as = sha(data)) =>
    call(url, 'PUT', `/photo-backups/${as}`, { key, body: data });

  assert.equal((await put(a.key, original)).status, 201);
  assert.equal((await put(a.key, original)).status, 200, 'a retry changes nothing');
  assert.equal((await put(a.key, original, sha(original).replace(/^./, '0'))).status, 400);
  assert.equal((await put(a.key, Buffer.alloc(0), sha(Buffer.alloc(0)))).status, 400);
  assert.equal((await put(a.key, original, 'nope')).status, 400);
  assert.equal((await put('rm3_nope', original)).status, 401);

  // Stored encrypted: no file in storage holds the original's bytes.
  const stored = filesUnder(path.join(dataDir, 'files'));
  assert.ok(stored.length > 0);
  assert.ok(stored.every((f) => !f.includes(Buffer.from('original photo'))));

  const back = await call(url, 'GET', `/photo-backups/${sha(original)}`, { key: a.key });
  assert.equal(back.status, 200);
  assert.ok(back.bytes.equals(original));
  // Another club's key doesn't reach it.
  assert.equal(
    (await call(url, 'GET', `/photo-backups/${sha(original)}`, { key: b.key })).status,
    404,
  );
  assert.deepEqual((await call(url, 'GET', '/photo-backups', { key: b.key })).body, {
    items: [],
    next: null,
  });

  // Pages.
  const more = [Buffer.from('two'), Buffer.from('three')];
  for (const f of more) assert.equal((await put(a.key, f)).status, 201);
  const first = await call(url, 'GET', '/photo-backups?limit=2', { key: a.key });
  assert.equal(first.body.items.length, 2);
  assert.ok(first.body.next);
  const rest = await call(url, 'GET', `/photo-backups?limit=2&after=${first.body.next}`, {
    key: a.key,
  });
  assert.equal(rest.body.items.length, 1);
  assert.equal(rest.body.next, null);
  const all = [...first.body.items, ...rest.body.items].map((/** @type {any} */ i) => i.sha256);
  assert.deepEqual(all, [original, ...more].map(sha).sort());
  const listed = [...first.body.items, ...rest.body.items].find(
    (/** @type {any} */ i) => i.sha256 === sha(original),
  );
  assert.equal(listed.size, original.length);
  // An upper-case fingerprint means the same.
  assert.equal(
    (await call(url, 'GET', `/photo-backups?after=${sha(original).toUpperCase()}`, { key: a.key }))
      .status,
    200,
  );
  assert.equal((await call(url, 'GET', '/photo-backups?limit=0', { key: a.key })).status, 400);

  // Delete.
  assert.equal(
    (await call(url, 'DELETE', `/photo-backups/${sha(more[0])}`, { key: b.key })).status,
    404,
  );
  assert.equal(
    (await call(url, 'DELETE', `/photo-backups/${sha(more[0])}`, { key: a.key })).status,
    200,
  );
  assert.equal(
    (await call(url, 'GET', `/photo-backups/${sha(more[0])}`, { key: a.key })).status,
    404,
  );
  assert.equal(photoBackupsRepo(db).usage(a.club.id).count, 2);

  // The club's files list them, and a merge keeps one copy.
  const keyOf = (/** @type {number} */ clubId, /** @type {Buffer} */ f) =>
    photoBackupsRepo(db).get(clubId, sha(f))?.storageKey;
  assert.ok(clubFiles(db, a.club.id).includes(/** @type {string} */ (keyOf(a.club.id, original))));
  assert.equal((await put(b.key, original)).status, 201);
  const aCopy = /** @type {string} */ (keyOf(a.club.id, original));
  const merged = db.transaction(() => mergeClubs(db, a.club.id, b.club.id));
  assert.ok(merged.dropFiles.includes(aCopy), "the merged club's copy goes");
  assert.equal(photoBackupsRepo(db).usage(b.club.id).count, 2);
});

test("a club's photo backup space has a limit", async (t) => {
  const { url, running } = await startTestServer(t, { RMLIVE_PHOTO_BACKUP_QUOTA_GB: '1' });
  const a = addClub(running.db, 'nwr');
  photoBackupsRepo(running.db).insert({
    clubId: a.club.id,
    sha256: 'f'.repeat(64),
    bytes: 2 ** 30,
    storageKey: 'photo-backups/x.bin',
  });
  const data = Buffer.from('one more');
  const res = await call(url, 'PUT', `/photo-backups/${sha(data)}`, { key: a.key, body: data });
  assert.equal(res.status, 507);
  assert.match(res.body.error.message, /full/);
});
