// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import { test } from 'node:test';
import { clubFiles, mergeClubs } from '../../src/db/repos/clubMerge.js';
import { eventsRepo } from '../../src/db/repos/events.js';
import { photosRepo } from '../../src/db/repos/photos.js';
import { addClub, rm } from '../helpers/rm.js';
import { startTestServer } from '../helpers/server.js';

// Photos from RM 3 (L18): files by fingerprint, the `photo` ingest kind, quotas, club isolation.

/** A tiny JPEG-shaped file: the start, a frame marker, some bytes and the end. */
const jpeg = (/** @type {string} */ text) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from(text),
    Buffer.from([0xff, 0xd9]),
  ]);
const sha = (/** @type {Buffer} */ data) => createHash('sha256').update(data).digest('hex');

/**
 * One request with any body and headers.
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
        headers: { host, ...headers, ...(body ? { 'content-length': String(body.length) } : {}) },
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
  /** @param {string} key @param {Buffer} data @param {string} [size] @param {string} [as] */
  const put = (key, data, size = 'display', as = sha(data)) =>
    call(server.url, 'PUT', `/api/v1/photos/${as}`, {
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'image/jpeg',
        'x-photo-size': size,
      },
      body: data,
    });
  /** @param {string} key @param {unknown} list */
  const missing = (key, list) =>
    call(server.url, 'POST', '/api/v1/photos/missing', {
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify({ sha256: list })),
    });
  return { ...server, db, a, b, put, missing };
}

test('hello says live takes photos', async (t) => {
  const { url, a } = await setup(t);
  const hello = await rm(url, a.key).hello();
  assert.equal(hello.status, 200);
  assert.deepEqual(hello.body.capabilities, ['photos', 'photo-backups']);
});

test('files by fingerprint: asked, sent once, checked, kept apart per club', async (t) => {
  const { a, b, put, missing, db } = await setup(t);
  const display = jpeg('display');
  const thumb = jpeg('thumb');
  const both = [sha(display), sha(thumb).toUpperCase()];
  assert.deepEqual((await missing(a.key, both)).body, { missing: [sha(display), sha(thumb)] });

  assert.equal((await put(a.key, display)).status, 201);
  assert.equal((await put(a.key, display)).status, 200, 'a retry changes nothing');
  assert.equal((await put(a.key, thumb, 'thumb')).status, 201);
  assert.deepEqual((await missing(a.key, both)).body, { missing: [] });
  // Another club's files are its own.
  assert.equal((await missing(b.key, both)).body.missing.length, 2);
  assert.equal(photosRepo(db).usage(a.club.id), display.length + thumb.length);

  const other = jpeg('other');
  assert.equal((await put(a.key, other, 'display', sha(display).replace(/^./, '0'))).status, 400);
  assert.equal((await put(a.key, Buffer.from('not a jpeg'))).status, 400);
  assert.equal((await put(a.key, other, 'huge')).status, 400);
  assert.equal((await put(a.key, jpeg('x'.repeat(2 * 1024 * 1024)))).status, 413);
  assert.equal((await put('rm3_nope', other)).status, 401);
  assert.equal((await missing(a.key, ['nope'])).status, 400);
  assert.equal((await missing('rm3_nope', both)).status, 401);
  assert.equal((await missing('', both)).status, 401);
  assert.equal((await missing(a.key, Array(501).fill(sha(other)))).status, 400);
});

test("a club's photo space has a limit", async (t) => {
  const { a, put, db } = await setup(t);
  photosRepo(db).addBlob({
    clubId: a.club.id,
    sha256: 'f'.repeat(64),
    sizeName: 'display',
    bytes: 50 * 2 ** 30,
    storageKey: 'p/00000000000000000000000000000000.jpg',
  });
  const res = await put(a.key, jpeg('one more'));
  assert.equal(res.status, 507);
  assert.match(res.body.error.message, /full/);
  // The refused file's public copy isn't left behind untracked.
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM file_removals').get()?.n, 0);
});

test('the photo kind: shown once both files are here, removed, hidden, and replaced whole', async (t) => {
  const ctx = await setup(t);
  const { url, a, put, db } = ctx;
  const client = rm(url, a.key);
  const liveId = randomUUID();
  const display = jpeg('d');
  const thumb = jpeg('t');
  const photo = (/** @type {Record<string, unknown>} */ more = {}) => ({
    kind: 'photo',
    rowId: 7,
    data: {
      photoKind: 'event',
      sha256: sha(display),
      thumbSha256: sha(thumb),
      width: 2048,
      height: 1365,
      caption: 'Turn 3',
      credit: 'Sam',
      takenAt: 1_800_000_000_000,
      participantIds: [1, 2],
      uploadedBy: 'never stored',
      ...more,
    },
  });
  assert.equal((await client.full(liveId, 5, [photo()])).status, 200);
  const event = /** @type {any} */ (eventsRepo(db).get(a.club.id, liveId));
  const shown = () => photosRepo(db).shown(a.club.id, event.id);
  assert.deepEqual(shown(), [], 'waits for its files');

  await put(a.key, display);
  await put(a.key, thumb, 'thumb');
  const [one] = shown();
  assert.equal(one.rowId, 7);
  assert.equal(one.caption, 'Turn 3');
  assert.deepEqual(one.participantIds, [1, 2]);
  assert.equal(/** @type {any} */ (one).uploadedBy, undefined);
  assert.match(one.displayKey, /^p\/[0-9a-f]{32}\.jpg$/);

  // Another club holding the same files can't read this club's event.
  const { b } = ctx;
  await put(b.key, display);
  await put(b.key, thumb, 'thumb');
  assert.deepEqual(photosRepo(db).shown(b.club.id, event.id), []);

  // A file is served (disk storage) with a long cache.
  const file = await call(url, 'GET', `/photo-files/${one.displayKey}`);
  assert.equal(file.status, 200);
  assert.deepEqual(file.bytes, display);
  assert.match(String(file.headers['cache-control']), /immutable/);
  // Only on the platform host, never a club's address.
  assert.notEqual(
    (await call(url, 'GET', `/photo-files/${one.displayKey}`, { host: 'nwr.axti.test' })).headers[
      'content-type'
    ],
    'image/jpeg',
  );
  // Photos of an event RM removed aren't shown.
  db.prepare('UPDATE events SET removed_at = 1 WHERE id = ?').run(event.id);
  assert.deepEqual(shown(), []);
  db.prepare('UPDATE events SET removed_at = NULL WHERE id = ?').run(event.id);

  // Removed; an older change can't bring it back.
  await client.delta(liveId, [{ id: 9, kind: 'photo', rowId: 7, deleted: true }]);
  assert.deepEqual(shown(), []);
  await client.delta(liveId, [{ id: 8, deleted: false, ...photo() }]);
  assert.deepEqual(shown(), []);
  await client.delta(liveId, [{ id: 10, deleted: false, ...photo({ caption: 'Back' }) }]);
  assert.equal(shown()[0].caption, 'Back');

  // Hidden by the club on live: stays hidden whatever RM sends.
  photosRepo(db).hide(a.club.id, sha(display));
  await client.delta(liveId, [{ id: 11, deleted: false, ...photo({ caption: 'Again' }) }]);
  assert.deepEqual(shown(), []);

  // A whole send without the photo removes it.
  db.prepare('DELETE FROM photo_hides').run();
  assert.equal(shown().length, 1);
  await client.full(liveId, 12, []);
  assert.deepEqual(shown(), []);

  const bad = await client.delta(liveId, [
    { id: 13, deleted: false, ...photo({ sha256: 'nope' }) },
  ]);
  assert.equal(bad.status, 400);
});

test('merging clubs keeps their photo files; deleting one lists them for removal', async (t) => {
  const { a, b, put, db } = await setup(t);
  const shared = jpeg('shared');
  const own = jpeg('own');
  await put(a.key, shared);
  await put(b.key, shared);
  await put(a.key, own);
  const aShared = /** @type {any} */ (photosRepo(db).blob(a.club.id, sha(shared))).storageKey;
  assert.ok(clubFiles(db, a.club.id).includes(aShared));
  const merged = db.transaction(() => mergeClubs(db, a.club.id, b.club.id));
  assert.deepEqual(merged.dropFiles, [aShared], 'the copy both had is dropped');
  assert.ok(photosRepo(db).blob(b.club.id, sha(own)), 'the rest moves');
  assert.equal(photosRepo(db).blob(b.club.id, sha(shared))?.storageKey !== aShared, true);
});

test("an event's photos on its club's address, and viewers told when they change (L19)", async (t) => {
  const { url, a, b, put, running } = await setup(t);
  running.app.locals.directory.refresh();
  const client = rm(url, a.key);
  const liveId = randomUUID();
  const display = jpeg('gallery-d');
  const thumb = jpeg('gallery-t');
  /** @type {any[]} */
  const updates = [];
  const stop = running.app.locals.hub.subscribe(
    (/** @type {number} */ _eventId, /** @type {any} */ update) => updates.push(update),
  );
  t.after(stop);
  const sent = await client.full(liveId, 5, [
    {
      kind: 'photo',
      rowId: 3,
      data: {
        photoKind: 'event',
        sha256: sha(display),
        thumbSha256: sha(thumb),
        width: 2048,
        height: 1365,
        caption: 'Start line',
        credit: 'Sam',
        participantIds: [4],
      },
    },
  ]);
  const pathId = new URL(sent.body.events[0].url).pathname.split('/').pop();
  const list = (/** @type {string} */ host = 'nwr.axti.test') =>
    call(url, 'GET', `/api/v1/events/${pathId}/photos`, { host });
  assert.deepEqual((await list()).body, { items: [] }, 'not before its files');

  const updatedAt = async () =>
    (await call(url, 'GET', `/api/v1/events/${pathId}`, { host: 'nwr.axti.test' })).body.event
      .updatedAt;
  const before = await updatedAt();
  updates.length = 0;
  await put(a.key, display);
  assert.equal(updates.length, 0, 'not while its thumbnail is missing');
  await put(a.key, thumb, 'thumb');
  // The file that lets the photo show tells the event's viewers to look again.
  assert.equal(updates.filter((u) => u.photos && u.pathId === pathId).length, 1);
  assert.equal(await updatedAt(), before, 'the results did not change');
  const shown = await list();
  assert.equal(shown.status, 200);
  const [item] = shown.body.items;
  assert.equal(item.id, 3);
  assert.equal(item.kind, 'event');
  assert.equal(item.caption, 'Start line');
  assert.equal(item.credit, 'Sam');
  assert.deepEqual(item.participantIds, [4]);
  // Disk storage: the platform host serves the files, so the URLs are absolute.
  assert.match(item.url, /^http:\/\/live\.axti\.test(:\d+)?\/photo-files\/p\/[0-9a-f]{32}\.jpg$/);
  assert.match(item.thumbUrl, /\/photo-files\/p\//);
  // The club pages' policy allows images from there.
  const page = await call(url, 'GET', `/e/${pathId}`, { host: 'nwr.axti.test' });
  assert.match(
    String(page.headers['content-security-policy']),
    /img-src 'self' data: http:\/\/live\.axti\.test/,
  );

  // Another club's address doesn't have it; nor does an unknown event.
  assert.equal((await list('oreg.axti.test')).status, 404);
  assert.equal(
    (await call(url, 'GET', '/api/v1/events/nope/photos', { host: 'nwr.axti.test' })).status,
    404,
  );
  assert.ok(b);

  // A photo change from RM tells viewers too.
  updates.length = 0;
  await client.delta(liveId, [{ id: 6, kind: 'photo', rowId: 3, deleted: true }]);
  assert.equal(updates.at(-1)?.photos, true);
  assert.deepEqual((await list()).body.items, []);
});
