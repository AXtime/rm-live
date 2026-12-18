// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { MAX_BACKUP_BYTES } from '../../src/backups/store.js';
import { newLegacyKey } from '../../src/clubs/keys.js';
import { auditRepo } from '../../src/db/repos/audit.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { apiClient } from '../helpers/client.js';
import { addClub } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// Cloud backups (L6): RM 3's /api/v1/backups, RM 2.3's /api/backup and the club page.

const PASSWORD = 'a long test password';
const CLUB = {
  name: 'Northwest Region SCCA',
  shortName: 'NWR',
  slug: 'nwr',
  website: 'https://nwr.example.org',
  nationalBody: 'SCCA',
  timeZone: 'America/Los_Angeles',
};

/** A fake zip: the local file header magic, then bytes. */
const zip = (/** @type {string} */ text) =>
  Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.from(text)]);

/**
 * One request with any body and headers; the answer as bytes and, if it parses, JSON.
 * @param {string} url
 * @param {string} method
 * @param {string} p
 * @param {{ host?: string, headers?: Record<string, string>, body?: Buffer }} [options]
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, bytes: Buffer, body: any }>}
 */
function call(url, method, p, { host = 'live.axti.test', headers = {}, body } = {}) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: p,
        method,
        headers: {
          host,
          ...headers,
          ...(body ? { 'content-length': String(body.length) } : {}),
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
          resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, body: parsed });
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const a = addClub(db, 'nwr');
  const b = addClub(db, 'oreg');
  const legacy = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: a.club.id,
    kind: 'rm2-legacy',
    keyHash: legacy.hash,
    prefix: legacy.prefix,
    createdBy: null,
  });
  server.running.app.locals.directory.refresh();
  const url = server.url;
  /** RM 3's calls. */
  const rm3 = (/** @type {string} */ key) => ({
    /** @param {Buffer} data @param {Record<string, string>} [headers] */
    upload: (
      data,
      headers = {
        'x-backup-label': encodeURIComponent('After event 3'),
        'x-backup-format': 'axtbak',
      },
    ) =>
      call(url, 'POST', '/api/v1/backups', {
        body: data,
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/octet-stream',
          ...headers,
        },
      }),
    list: () =>
      call(url, 'GET', '/api/v1/backups', { headers: { authorization: `Bearer ${key}` } }),
    get: (/** @type {string} */ id) =>
      call(url, 'GET', `/api/v1/backups/${id}`, { headers: { authorization: `Bearer ${key}` } }),
    del: (/** @type {string} */ id) =>
      call(url, 'DELETE', `/api/v1/backups/${id}`, { headers: { authorization: `Bearer ${key}` } }),
  });
  /** RM 2.3's calls. */
  const rm2 = (/** @type {string} */ key = legacy.key) => ({
    /** @param {string} name @param {Buffer} data */
    upload: async (name, data) => {
      const fd = new FormData();
      fd.append('file', new Blob([new Uint8Array(data)]), name);
      const encoded = new Response(fd);
      return call(url, 'POST', `/api/backup?cloudkey=${key}`, {
        body: Buffer.from(await encoded.arrayBuffer()),
        headers: { 'content-type': String(encoded.headers.get('content-type')) },
      });
    },
    // RM 2.3 asks with a slash before the query.
    list: () => call(url, 'GET', `/api/backup/?cloudkey=${key}`),
    get: (/** @type {string} */ name) => call(url, 'GET', `/api/backup/${name}?cloudkey=${key}`),
    del: (/** @type {string} */ name) => call(url, 'DELETE', `/api/backup/${name}?cloudkey=${key}`),
  });
  return { ...server, db, a, b, rm3, rm2, legacyKey: legacy.key };
}

test('RM 3 uploads, lists, downloads and deletes its club’s backups, stored encrypted', async (t) => {
  const { a, b, rm3, dataDir } = await setup(t);
  const data = Buffer.from('axtbak backup bytes: Ann Lee 44.415');
  const up = await rm3(a.key).upload(data);
  assert.equal(up.status, 201);
  const item = up.body.item;
  assert.equal(item.label, 'After event 3');
  assert.equal(item.format, 'axtbak');
  assert.equal(item.size, data.length);
  assert.match(item.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(item).sort(), [
    'createdAt',
    'format',
    'id',
    'label',
    'sha256',
    'size',
  ]);

  assert.deepEqual((await rm3(a.key).list()).body.items, [item]);
  const got = await rm3(a.key).get(item.id);
  assert.equal(got.status, 200);
  assert.deepEqual(got.bytes, data);
  assert.match(
    String(got.headers['content-disposition']),
    /^attachment; filename="?axtime-backup_After_event_3_\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}_[0-9a-f]{8}\.axtbak"?$/,
  );

  // On disk the file is encrypted.
  const dir = path.join(dataDir, 'files', 'backups', String(a.club.id));
  const [stored] = await readdir(dir);
  const onDisk = await readFile(path.join(dir, stored));
  assert.equal(onDisk.subarray(0, 5).toString(), 'RMLB1');
  assert.equal(onDisk.includes(Buffer.from('Ann Lee')), false);

  // Another club's key sees none of it.
  assert.deepEqual((await rm3(b.key).list()).body.items, []);
  assert.equal((await rm3(b.key).get(item.id)).status, 404);
  assert.equal((await rm3(b.key).del(item.id)).status, 404);

  assert.deepEqual((await rm3(a.key).del(item.id)).body, { ok: true });
  assert.deepEqual((await rm3(a.key).list()).body.items, []);
  assert.deepEqual(await readdir(dir), []);
});

test('RM 3 backup calls check the key, the headers and the host', async (t) => {
  const { url, a, rm3, legacyKey } = await setup(t);
  const data = Buffer.from('x');
  assert.equal((await rm3('rml_nope').upload(data)).status, 401);
  assert.equal((await rm3(legacyKey).list()).status, 401, 'an RM 2.3 key never works here');
  assert.equal((await call(url, 'GET', '/api/v1/backups')).status, 401);
  const noLabel = await rm3(a.key).upload(data, { 'x-backup-format': 'axtbak' });
  assert.equal(noLabel.status, 400);
  const wrongFormat = await rm3(a.key).upload(data, {
    'x-backup-label': 'x',
    'x-backup-format': 'zip',
  });
  assert.equal(wrongFormat.status, 400);
  assert.equal((await rm3(a.key).upload(Buffer.alloc(0))).status, 400);
  const badEncoding = await rm3(a.key).upload(data, {
    'x-backup-label': '%E0%A4%A',
    'x-backup-format': 'axtbak',
  });
  assert.equal(badEncoding.status, 400);
  assert.equal((await rm3(a.key).get('../../etc')).status, 404);
  const onClubHost = await call(url, 'GET', '/api/v1/backups', {
    host: 'nwr.axti.test',
    headers: { authorization: `Bearer ${a.key}` },
  });
  assert.equal(onClubHost.status, 404);
});

test('RM 2.3 backs up, lists, restores and deletes as it always has', async (t) => {
  const { a, rm2, rm3 } = await setup(t);
  const name = 'axtime-backup_Before_points_3_2027-04-11-07-30-00.zip';
  const data = zip('rm 2.3 backup');
  assert.deepEqual((await rm2().upload(name, data)).body, { success: true, message: '' });
  // RM 3 backups aren't RM 2.3's to restore.
  await rm3(a.key).upload(Buffer.from('rm3 data'));

  const list = await rm2().list();
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, [{ filename: name, size: data.length }]);
  const got = await rm2().get(name);
  assert.equal(got.status, 200);
  assert.deepEqual(got.bytes, data);

  // The same name again replaces it.
  await rm2().upload(name, zip('newer'));
  assert.deepEqual((await rm2().list()).body, [{ filename: name, size: zip('newer').length }]);

  // RM 3 sees both formats.
  const formats = (await rm3(a.key).list()).body.items.map((/** @type {any} */ i) => i.format);
  assert.deepEqual(formats.sort(), ['axtbak', 'rm2']);

  assert.deepEqual((await rm2().del(name)).body, { success: true, message: '' });
  assert.equal((await rm2().get(name)).status, 404);
  assert.deepEqual((await rm2().list()).body, []);
});

test('RM 2.3 backup calls check the key, the file name and the file', async (t) => {
  const { db, b, rm2 } = await setup(t);
  const name = 'axtime-backup_x_2027-04-11-07-30-00.zip';
  assert.equal((await rm2('not-a-key-not-a-key-not-a-key-ab').list()).status, 401);
  assert.equal((await rm2().upload('evil/../x.zip', zip('x'))).status, 400);
  assert.equal((await rm2().upload('axtime-backup_x_today.zip', zip('x'))).status, 400);
  assert.equal((await rm2().upload(name, Buffer.from('not a zip'))).status, 400);
  assert.equal((await rm2().upload(name, Buffer.from('PKnot-a-zip'))).status, 400);

  // Another club's RM 2.3 key can't reach this club's backup.
  await rm2().upload(name, zip('x'));
  const other = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: b.club.id,
    kind: 'rm2-legacy',
    keyHash: other.hash,
    prefix: other.prefix,
    createdBy: null,
  });
  assert.deepEqual((await rm2(other.key).list()).body, []);
  assert.equal((await rm2(other.key).get(name)).status, 404);
  assert.equal((await rm2(other.key).del(name)).status, 404);
  assert.equal((await rm2().get(name)).status, 200);
});

test('labels can be any text, and uploads never replace each other by accident', async (t) => {
  const { a, rm2, rm3 } = await setup(t);
  const headers = {
    'x-backup-label': encodeURIComponent('Saison été 春'),
    'x-backup-format': 'axtbak',
  };
  const [one, two] = await Promise.all([
    rm3(a.key).upload(Buffer.from('one'), headers),
    rm3(a.key).upload(Buffer.from('two'), headers),
  ]);
  assert.equal(one.body.item.label, 'Saison été 春');
  assert.equal((await rm3(a.key).list()).body.items.length, 2, 'both kept');
  assert.deepEqual((await rm3(a.key).get(two.body.item.id)).bytes, Buffer.from('two'));

  // An RM 2.3 zip with a Unicode label still downloads.
  const name = 'axtime-backup_春季_2027-04-11-07-30-00.zip';
  await rm2().upload(name, zip('spring'));
  const got = await rm2().get(encodeURIComponent(name));
  assert.equal(got.status, 200);
  assert.match(String(got.headers['content-disposition']), /filename\*=UTF-8''/);
});

test('a damaged backup file is refused, not restored', async (t) => {
  const { a, rm3, dataDir } = await setup(t);
  const { writeFile } = await import('node:fs/promises');
  const item = (await rm3(a.key).upload(Buffer.from('important'))).body.item;
  const dir = path.join(dataDir, 'files', 'backups', String(a.club.id));
  const [stored] = await readdir(dir);
  const file = await readFile(path.join(dir, stored));
  file[file.length - 1] ^= 1;
  await writeFile(path.join(dir, stored), file);
  assert.equal((await rm3(a.key).get(item.id)).status, 500);
});

test('Admins and Managers see, download and delete the club’s backups on its page', async (t) => {
  const server = await startTestServer(t);
  const { url, sent, db } = { ...server, db: server.running.db };
  const platform = apiClient(url);
  await platform.post('/auth/signup', {
    name: 'Alex',
    email: 'admin@example.com',
    password: PASSWORD,
  });
  await platform.post('/auth/verify', {
    token: tokenFromMail(sent, 'admin@example.com', '/verify'),
    password: PASSWORD,
  });
  const reg = await platform.post('/clubs', CLUB);
  assert.equal(reg.status, 201);
  const handoff = await platform.post('/auth/handoff', { slug: 'nwr' });
  const admin = apiClient(url, { host: 'nwr.axti.test' });
  await admin.post('/auth/handoff/redeem', { token: new URL(handoff.body.url).hash.slice(1) });

  const data = Buffer.from('club data');
  const up = await call(url, 'POST', '/api/v1/backups', {
    body: data,
    headers: {
      authorization: `Bearer ${reg.body.key}`,
      'content-type': 'application/octet-stream',
      'x-backup-label': 'Season end',
      'x-backup-format': 'axtbak',
    },
  });
  const id = up.body.item.id;

  const list = await admin.get('/club/backups');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.items.map((/** @type {any} */ i) => [i.id, i.label]),
    [[id, 'Season end']],
  );
  assert.deepEqual(list.body.usage, { count: 1, bytes: data.length });

  // Nobody else: not logged in, or on the platform host.
  const anon = apiClient(url, { host: 'nwr.axti.test' });
  assert.equal((await anon.get('/club/backups')).status, 401);
  assert.equal((await anon.get(`/club/backups/${id}/file`)).status, 401);
  assert.equal((await anon.del(`/club/backups/${id}`)).status, 401);
  assert.equal((await platform.get('/club/backups')).status, 404);

  const file = await call(url, 'GET', `/api/v1/club/backups/${id}/file`, {
    host: 'nwr.axti.test',
    headers: { cookie: admin.cookie ?? '' },
  });
  assert.equal(file.status, 200);
  assert.deepEqual(file.bytes, data);

  assert.equal((await admin.del(`/club/backups/${id}`)).status, 204);
  assert.deepEqual((await admin.get('/club/backups')).body.items, []);
  const [entry] = auditRepo(db).listForClub(1, { limit: 1 });
  assert.equal(entry.action, 'backup.deleted');
});

test('an RM 3 backup over 95 MB gets this server’s 413, under Cloudflare’s 100 MB limit', async (t) => {
  const { a, url } = await setup(t);
  // Cloudflare (Free and Pro) refuses bodies over 100 MB with its own page; the app's limit must
  // stay below that so RM gets a JSON error it can show.
  assert.equal(MAX_BACKUP_BYTES, 95 * 1024 * 1024);
  assert.ok(MAX_BACKUP_BYTES < 100 * 1000 * 1000);
  // Only the declared size is sent: the server refuses it before reading the body.
  const answer = await new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: '/api/v1/backups',
        method: 'POST',
        headers: {
          host: 'live.axti.test',
          authorization: `Bearer ${a.key}`,
          'content-type': 'application/octet-stream',
          'x-backup-label': 'Too big',
          'x-backup-format': 'axtbak',
          'content-length': String(MAX_BACKUP_BYTES + 1),
        },
      },
      (res) => {
        /** @type {Buffer[]} */
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) });
          req.destroy();
        });
      },
    );
    req.on('error', reject);
    req.flushHeaders();
  });
  assert.equal(answer.status, 413);
  assert.equal(answer.body.error.code, 'validation');
});
