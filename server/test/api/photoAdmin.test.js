// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { mergeClubs } from '../../src/db/repos/clubMerge.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { fileRemovalsRepo } from '../../src/db/repos/fileRemovals.js';
import { membershipsRepo } from '../../src/db/repos/memberships.js';
import { photosRepo, UNUSED_FILE_GRACE_MS } from '../../src/db/repos/photos.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { dropUnusedPhotoFiles } from '../../src/ops/nightly.js';
import { apiClient } from '../helpers/client.js';
import { addClub, rm } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// The club admin's Photos page and viewers' reports (L20).

const PASSWORD = 'a long test password';
const CLUB = {
  name: 'Northwest Region SCCA',
  shortName: 'NWR',
  slug: 'nwr',
  website: 'https://nwr.example.org',
  nationalBody: 'SCCA',
  timeZone: 'America/Los_Angeles',
};

/** A tiny JPEG-shaped file. */
const jpeg = (/** @type {string} */ text) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from(text),
    Buffer.from([0xff, 0xd9]),
  ]);
const sha = (/** @type {Buffer} */ data) => createHash('sha256').update(data).digest('hex');

/**
 * Send a photo file as RM does.
 * @param {string} url @param {string} key @param {Buffer} data @param {string} size
 * @returns {Promise<number>}
 */
function putFile(url, key, data, size) {
  const base = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: `/api/v1/photos/${sha(data)}`,
        method: 'PUT',
        headers: {
          host: 'live.axti.test',
          authorization: `Bearer ${key}`,
          'content-type': 'image/jpeg',
          'x-photo-size': size,
          'content-length': String(data.length),
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

/**
 * A JSON call with the club key, as RM makes it.
 * @param {string} url @param {string} key @param {string} p @param {unknown} body
 */
function call(url, key, p, body) {
  const base = new URL(url);
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: `/api/v1${p}`,
        method: 'POST',
        headers: {
          host: 'live.axti.test',
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(payload)),
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => {
          text += c;
        });
        res.on('end', () => resolve(JSON.parse(text)));
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

/** @param {{ url: string, sent: any[] }} server @param {string} email */
async function person({ url, sent }, email) {
  const api = apiClient(url);
  await api.post('/auth/signup', { name: email.split('@')[0], email, password: PASSWORD });
  const res = await api.post('/auth/verify', {
    token: tokenFromMail(sent, email, '/verify'),
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  return api;
}

/** @param {string} url @param {ReturnType<typeof apiClient>} platform @param {string} slug */
async function onClub(url, platform, slug) {
  const res = await platform.post('/auth/handoff', { slug });
  assert.equal(res.status, 200);
  const api = apiClient(url, { host: `${slug}.axti.test` });
  await api.post('/auth/handoff/redeem', { token: new URL(res.body.url).hash.slice(1) });
  return api;
}

/** A photo record as RM sends it. @param {number} rowId @param {Buffer} d @param {Buffer} t */
const photoRow = (rowId, d, t, caption = '') => ({
  kind: 'photo',
  rowId,
  data: {
    photoKind: 'event',
    sha256: sha(d),
    thumbSha256: sha(t),
    width: 2048,
    height: 1365,
    caption,
    credit: '',
    participantIds: [],
  },
});

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db } = server.running;
  addClub(db, 'oreg');
  const alex = await person(server, 'alex@example.com');
  const reg = await alex.post('/clubs', CLUB);
  assert.equal(reg.status, 201);
  const nwr = /** @type {import('../../src/db/repos/clubs.js').Club} */ (
    clubsRepo(db).getBySlug('nwr')
  );
  const pat = await person(server, 'pat@example.com');
  const patId = /** @type {any} */ (usersRepo(db).getByEmail('pat@example.com')).id;
  membershipsRepo(db).upsert(nwr.id, patId, 'manager');
  server.running.app.locals.directory.refresh();
  const key = reg.body.key;
  const client = rm(server.url, key);
  // Two photos of one event, with their files.
  const files = [jpeg('d1'), jpeg('t1'), jpeg('d2'), jpeg('t2')];
  for (const [i, f] of files.entries()) {
    assert.equal(await putFile(server.url, key, f, i % 2 ? 'thumb' : 'display'), 201);
  }
  const liveId = randomUUID();
  const sent = await client.full(liveId, 5, [
    photoRow(1, files[0], files[1], 'Start line'),
    photoRow(2, files[2], files[3], 'Turn 4'),
  ]);
  const pathId = new URL(sent.body.events[0].url).pathname.split('/').pop() ?? '';
  /** @type {any[]} */
  const updates = [];
  t.after(
    server.running.app.locals.hub.subscribe((/** @type {number} */ _e, /** @type {any} */ u) =>
      updates.push(u),
    ),
  );
  const publicSite = apiClient(server.url, { host: 'nwr.axti.test' });
  return {
    ...server,
    db,
    nwr,
    key,
    client,
    liveId,
    pathId,
    files,
    updates,
    admin: await onClub(server.url, alex, 'nwr'),
    manager: await onClub(server.url, pat, 'nwr'),
    publicSite,
    shown: async () =>
      (await publicSite.get(`/events/${pathId}/photos`)).body.items.map(
        (/** @type {any} */ p) => p.id,
      ),
  };
}

test('viewers report a photo; Admins get one email; a Manager dismisses or hides', async (t) => {
  const { publicSite, pathId, admin, manager, sent, files, nwr, db, url } = await setup(t);
  const report = (/** @type {number | string} */ id, /** @type {unknown} */ body) =>
    publicSite.post(`/events/${pathId}/photos/${id}/report`, body);
  const before = sent.length;

  assert.equal((await report(1, { reason: 'nope' })).status, 400);
  assert.equal((await report(1, { reason: 'other', note: 'x'.repeat(501) })).status, 400);
  assert.equal((await report(9, { reason: 'me' })).status, 404);
  assert.equal((await report('x', { reason: 'me' })).status, 400);
  assert.equal((await report(1, { reason: 'me', note: ' That is my kid ' })).status, 201);
  assert.equal((await report(1, { reason: 'inappropriate' })).status, 201);
  const mails = sent.slice(before);
  assert.equal(mails.length, 1, 'one email while reports wait');
  assert.equal(mails[0].to, 'alex@example.com');
  assert.match(mails[0].text, /I'm in it and want it taken down/);
  assert.match(mails[0].text, /That is my kid/);
  assert.match(mails[0].text, /nwr\.axti\.test(:\d+)?\/admin#photos/);
  // Another club's address doesn't know the event.
  const oreg = apiClient(url, { host: 'oreg.axti.test' });
  assert.equal(
    (await oreg.post(`/events/${pathId}/photos/1/report`, { reason: 'me' })).status,
    404,
  );

  // The admin list.
  assert.equal((await publicSite.get('/club/photos')).status, 401);
  const list = await manager.get('/club/photos');
  assert.equal(list.status, 200);
  assert.equal(list.body.enabled, true);
  assert.equal(
    list.body.usage.bytes,
    files.reduce((n, f) => n + f.length, 0),
  );
  assert.equal(list.body.usage.quotaBytes, 50 * 2 ** 30);
  assert.deepEqual(
    list.body.events.map((/** @type {any} */ e) => [e.pathId, e.photos, e.hidden]),
    [[pathId, 2, 0]],
  );
  assert.equal(list.body.reports.length, 2);
  assert.equal(list.body.reports[0].photoId, 1);
  assert.equal(list.body.reports[0].note, 'That is my kid');
  assert.match(list.body.reports[0].thumbUrl, /\/photo-files\/p\//);
  const photos = (await manager.get(`/club/photos/events/${pathId}`)).body.photos;
  assert.deepEqual(
    photos.map((/** @type {any} */ p) => [p.id, p.hidden, p.reports]),
    [
      [2, false, 0],
      [1, false, 2],
    ],
  );

  // Dismissing one; then the next report of the photo emails again only once both are closed.
  const [first, second] = list.body.reports;
  assert.equal((await manager.post(`/club/photo-reports/${first.id}/dismiss`)).status, 200);
  assert.equal((await manager.post(`/club/photo-reports/${first.id}/dismiss`)).status, 404);
  assert.equal((await manager.post('/club/photo-reports/abc/dismiss')).status, 400);
  assert.equal((await publicSite.post(`/club/photo-reports/${second.id}/dismiss`)).status, 401);
  // Hiding closes the rest.
  assert.equal(
    (await manager.patch(`/club/photos/${second.sha256}`, { hidden: true })).status,
    200,
  );
  assert.equal((await admin.get('/club/photos')).body.reports.length, 0);
  assert.equal(photosRepo(db).openReports(nwr.id).length, 0);
  // A hidden photo can't be reported.
  assert.equal((await report(1, { reason: 'me' })).status, 404);
});

test('reports are limited per address', async (t) => {
  const { publicSite, pathId } = await setup(t);
  for (let i = 0; i < 10; i++) {
    assert.equal(
      (await publicSite.post(`/events/${pathId}/photos/2/report`, { reason: 'other' })).status,
      201,
    );
  }
  const res = await publicSite.post(`/events/${pathId}/photos/2/report`, { reason: 'other' });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers['retry-after']) > 0);
});

test('hide and show a photo: viewers are told, and RM sending it again keeps it hidden', async (t) => {
  const { manager, admin, publicSite, files, shown, updates, client, liveId, pathId } =
    await setup(t);
  const d1 = sha(files[0]);
  assert.deepEqual(await shown(), [2, 1]);
  assert.equal((await publicSite.patch(`/club/photos/${d1}`, { hidden: true })).status, 401);
  assert.equal((await manager.patch(`/club/photos/${d1}`, { hidden: 'yes' })).status, 400);
  assert.equal((await manager.patch('/club/photos/nope', { hidden: true })).status, 400);
  assert.equal(
    (await manager.patch(`/club/photos/${'0'.repeat(64)}`, { hidden: true })).status,
    404,
  );

  updates.length = 0;
  assert.equal((await manager.patch(`/club/photos/${d1}`, { hidden: true })).status, 200);
  assert.deepEqual(await shown(), [2]);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].photos, true);
  assert.equal(updates[0].pathId, pathId);
  // Again changes nothing and tells nobody.
  assert.equal((await manager.patch(`/club/photos/${d1}`, { hidden: true })).status, 200);
  assert.equal(updates.length, 1);

  // RM sends the event whole again, with the photo under a new id: still hidden.
  await client.full(liveId, 9, [photoRow(7, files[0], files[1]), photoRow(2, files[2], files[3])]);
  assert.deepEqual(await shown(), [2]);
  const listed = (await admin.get(`/club/photos/events/${pathId}`)).body.photos;
  assert.deepEqual(
    listed.map((/** @type {any} */ p) => [p.id, p.hidden]),
    [
      [7, true],
      [2, false],
    ],
  );
  assert.equal((await admin.get('/club/photos')).body.events[0].hidden, 1);

  assert.equal((await manager.patch(`/club/photos/${d1}`, { hidden: false })).status, 200);
  assert.deepEqual(await shown(), [7, 2]);
});

test('Admins delete a photo or all of an event’s: files go, and it never shows again', async (t) => {
  const { manager, admin, files, shown, db, nwr, pathId, sent, dataDir, client, liveId, url, key } =
    await setup(t);
  const { publicSite } = { publicSite: apiClient(url, { host: 'nwr.axti.test' }) };
  const d1 = sha(files[0]);
  const keyOf = (/** @type {Buffer} */ f) => photosRepo(db).blob(nwr.id, sha(f))?.storageKey;
  const d1Key = /** @type {string} */ (keyOf(files[0]));
  assert.ok(existsSync(path.join(dataDir, 'photos', d1Key)));

  assert.equal((await manager.del(`/club/photos/${d1}`)).status, 403);
  assert.equal((await admin.del(`/club/photos/${'0'.repeat(64)}`)).status, 404);
  assert.equal((await admin.del(`/club/photos/${d1}`)).status, 204);
  assert.deepEqual(await shown(), [2]);
  assert.equal(keyOf(files[0]), undefined);
  assert.equal(keyOf(files[1]), undefined, 'its thumbnail too');
  assert.ok(!existsSync(path.join(dataDir, 'photos', d1Key)), 'removed from storage');
  assert.equal(fileRemovalsRepo(db).count(true), 0);
  const res = await manager.patch(`/club/photos/${d1}`, { hidden: false });
  assert.equal(res.status, 409);
  const listed = (await admin.get(`/club/photos/events/${pathId}`)).body.photos;
  assert.deepEqual(
    listed.map((/** @type {any} */ p) => p.id),
    [2],
    'a deleted photo is gone from the list',
  );
  // RM isn't asked for its files again, and a copy it sends anyway isn't kept.
  const missing = await call(url, key, '/photos/missing', { sha256: [d1, sha(files[1])] });
  assert.deepEqual(missing, { missing: [] });
  assert.equal(await putFile(url, key, files[0], 'display'), 200);
  assert.equal(keyOf(files[0]), undefined);
  assert.deepEqual(await shown(), [2]);

  // The whole event.
  const before = sent.length;
  assert.equal((await manager.del(`/club/events/${pathId}/photos`)).status, 403);
  assert.equal((await admin.del('/club/events/nope/photos')).status, 404);
  const all = await admin.del(`/club/events/${pathId}/photos`);
  assert.equal(all.status, 200);
  assert.equal(all.body.deleted, 1, 'the photo deleted before is not counted again');
  assert.deepEqual(await shown(), []);
  assert.equal(photosRepo(db).usage(nwr.id), 0);
  assert.match(
    sent
      .slice(before)
      .map((m) => m.subject)
      .join('\n'),
    /photos/,
  );
  await client.full(liveId, 12, [photoRow(1, files[0], files[1]), photoRow(2, files[2], files[3])]);
  assert.deepEqual(await shown(), []);
  // Again: nothing left to delete, nobody emailed.
  const mailsBefore = sent.length;
  assert.equal((await admin.del(`/club/events/${pathId}/photos`)).body.deleted, 0);
  assert.equal(sent.length, mailsBefore);
  assert.deepEqual((await admin.get('/club/photos')).body.events, []);
  // Bad input and no permission.
  assert.equal((await admin.del('/club/photos/nope')).status, 400);
  assert.equal((await admin.del('/club/events/NOPE/photos')).status, 400);
  assert.equal((await publicSite.del(`/club/photos/${d1}`)).status, 401);
});

test('deleting a photo keeps a file a hidden photo shares, so it can be shown again', async (t) => {
  const { admin, manager, files, shown, client, liveId, url, key } = await setup(t);
  // Photo 3 shares photo 2's thumbnail.
  const d3 = jpeg('d3');
  assert.equal(await putFile(url, key, d3, 'display'), 201);
  await client.delta(liveId, [{ id: 6, deleted: false, ...photoRow(3, d3, files[3]) }]);
  await manager.patch(`/club/photos/${sha(d3)}`, { hidden: true });
  assert.equal((await admin.del(`/club/photos/${sha(files[2])}`)).status, 204);
  assert.equal((await manager.patch(`/club/photos/${sha(d3)}`, { hidden: false })).status, 200);
  assert.deepEqual(await shown(), [3, 1]);
});

test("a later photo whose thumbnail is a deleted photo's file still gets it", async (t) => {
  const { admin, files, shown, client, liveId, url, key, db, nwr } = await setup(t);
  assert.equal((await admin.del(`/club/photos/${sha(files[0])}`)).status, 204);
  // RM sends a new photo whose thumbnail is the deleted photo's display copy.
  const d4 = jpeg('d4');
  assert.equal(await putFile(url, key, d4, 'display'), 201);
  await client.delta(liveId, [{ id: 6, deleted: false, ...photoRow(4, d4, files[0]) }]);
  assert.equal(photosRepo(db).deletedFile(nwr.id, sha(files[0])), false);
  assert.equal(await putFile(url, key, files[0], 'thumb'), 201);
  assert.deepEqual(await shown(), [4, 2]);
});

test("the club home's recent photos skip hidden ones and hidden events", async (t) => {
  const { publicSite, manager, files, pathId } = await setup(t);
  const recent = await publicSite.get('/photos/recent?limit=1');
  assert.equal(recent.status, 200);
  assert.deepEqual(
    recent.body.items.map((/** @type {any} */ p) => [p.id, p.pathId, p.caption]),
    [[2, pathId, 'Turn 4']],
  );
  assert.equal((await publicSite.get('/photos/recent?limit=99')).status, 400);
  await manager.patch(`/club/photos/${sha(files[2])}`, { hidden: true });
  assert.deepEqual(
    (await publicSite.get('/photos/recent')).body.items.map((/** @type {any} */ p) => p.id),
    [1],
  );
  await manager.patch(`/club/events/${pathId}`, { hidden: true });
  assert.deepEqual((await publicSite.get('/photos/recent')).body.items, []);
});

test('nightly: files no photo uses are dropped after a week', async (t) => {
  const { db, nwr, client, liveId, files, url, key } = await setup(t);
  const stray = jpeg('stray');
  assert.equal(await putFile(url, key, stray, 'display'), 201);
  // RM removes photo 2.
  await client.delta(liveId, [{ id: 6, kind: 'photo', rowId: 2, deleted: true }]);
  assert.equal(
    dropUnusedPhotoFiles(db, () => Date.now()),
    0,
    'not within the week',
  );
  const later = () => Date.now() + UNUSED_FILE_GRACE_MS + 1000;
  assert.equal(dropUnusedPhotoFiles(db, later), 3);
  const repo = photosRepo(db);
  assert.ok(repo.blob(nwr.id, sha(files[0])), 'in use');
  assert.equal(repo.blob(nwr.id, sha(files[2])), null);
  assert.equal(repo.blob(nwr.id, sha(stray)), null);
  assert.equal(fileRemovalsRepo(db).count(true), 3);
});

test('merging clubs keeps deletes and reports', async (t) => {
  const { db, nwr, admin, publicSite, pathId, files } = await setup(t);
  await publicSite.post(`/events/${pathId}/photos/2/report`, { reason: 'other' });
  assert.equal((await admin.del(`/club/photos/${sha(files[0])}`)).status, 204);
  const into = addClub(db, 'nwr2').club;
  // The club kept only hid the photo the other deleted: the delete wins.
  photosRepo(db).hide(into.id, sha(files[0]));
  db.transaction(() => mergeClubs(db, nwr.id, into.id));
  const repo = photosRepo(db);
  assert.deepEqual(repo.hideState(into.id, sha(files[0])), { hidden: true, filesRemoved: true });
  assert.equal(repo.openReports(into.id).length, 1);
});
