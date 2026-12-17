// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { dayIn } from '../../src/api/live.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { reportsRepo } from '../../src/db/repos/reports.js';
import { apiClient } from '../helpers/client.js';
import { addClub, EVENT, rm } from '../helpers/rm.js';
import { rm2Sheet, SAMPLE_ENTRIES } from '../helpers/rm2Sheet.js';
import { startTestServer } from '../helpers/server.js';

// Posted reports on a club's address (PB-07, PB-08) and the platform's lists (PB-01, PB-02).

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const db = server.running.db;
  const storage = server.running.app.locals.storage;
  const a = addClub(db, 'nwr');
  const b = addClub(db, 'oreg');
  server.running.app.locals.directory.refresh();
  /** @param {number} clubId @param {string} id @param {string} html */
  const addReport = async (clubId, id, html) => {
    const storageKey = `reports/${clubId}/${id}.html.gz`;
    await storage.put(storageKey, gzipSync(html));
    reportsRepo(db).save({
      id,
      clubId,
      rmEventId: `ev${id}`,
      name: `Report ${id}`,
      season: '2027',
      eventNumber: 3,
      eventDate: '2027-04-11',
      storageKey,
      size: html.length,
    });
  };
  return { ...server, db, a, b, addReport };
}

test('a club’s reports are listed and shown sandboxed, on its own address only', async (t) => {
  const { url, a, b, addReport } = await setup(t);
  await addReport(a.club.id, 'nwrReport1', '<h1>NWR results</h1><script>alert(1)</script>');
  await addReport(b.club.id, 'oregReport1', '<h1>OREG results</h1>');
  const nwr = apiClient(url, { host: 'nwr.axti.test' });

  const list = await nwr.get('/reports');
  assert.deepEqual(
    list.body.reports.map((/** @type {any} */ r) => [r.id, r.name, r.eventDate]),
    [['nwrReport1', 'Report nwrReport1', '2027-04-11']],
  );
  assert.equal(JSON.stringify(list.body).includes('storage'), false, 'no storage keys');
  assert.equal((await nwr.get('/reports/nwrReport1')).body.report.eventNumber, 3);

  const html = await nwr.get('/reports/nwrReport1/html');
  assert.equal(html.status, 200);
  assert.match(String(html.headers['content-type']), /^text\/html/);
  assert.match(String(html.headers['content-security-policy']), /^sandbox;/);
  assert.match(String(html.headers['content-security-policy']), /default-src 'none'/);
  assert.match(html.body, /NWR results/);
  const zipped = await nwr.get('/reports/nwrReport1/html', { 'accept-encoding': 'gzip' });
  assert.equal(zipped.headers['content-encoding'], 'gzip', 'sent as stored');

  // Another club's report doesn't exist here; the platform has no club reports.
  assert.equal((await nwr.get('/reports/oregReport1')).status, 404);
  assert.equal((await nwr.get('/reports/oregReport1/html')).status, 404);
  assert.equal((await nwr.get('/reports/..%2Fx/html')).status, 400);
  assert.equal((await apiClient(url).get('/reports')).status, 404);
});

test('the results archive counts every season’s sheets, and lists one season', async (t) => {
  const { url, db, a, b } = await setup(t);
  /** @param {number} clubId @param {string} id @param {string} season @param {string} date @param {number} n */
  const save = (clubId, id, season, date, n) =>
    reportsRepo(db).save({
      id,
      clubId,
      rmEventId: `ev${id}`,
      name: `Report ${id}`,
      season,
      eventNumber: n,
      eventDate: date,
      storageKey: `reports/${clubId}/${id}.html.gz`,
      size: 10,
    });
  // 230 sheets over 23 seasons, one with no season (its year) and one with neither.
  for (let year = 2004; year <= 2026; year++) {
    for (let n = 1; n <= 10; n++) {
      save(
        a.club.id,
        `r${year}n${String(n).padStart(2, '0')}`,
        String(year),
        `${year}-05-${10 + n}`,
        n,
      );
    }
  }
  save(a.club.id, 'noSeason1', '', '2003-05-01', 1);
  save(a.club.id, 'noDate0001', '', '', 0);
  save(a.club.id, 'namedNoDate', 'Zero', '', 0);
  save(b.club.id, 'oregOnly01', '1999', '1999-05-01', 1);

  const nwr = apiClient(url, { host: 'nwr.axti.test' });
  const archive = (await nwr.get('/reports/seasons')).body;
  assert.equal(archive.total, 233, 'every sheet, past the 200 a list sends');
  assert.equal(archive.seasons.length, 26);
  assert.deepEqual(archive.seasons[0], { season: '2026', reports: 10 });
  assert.deepEqual(archive.seasons.at(-3), { season: '2003', reports: 1 }, 'no season: its year');
  assert.deepEqual(archive.seasons.at(-2), { season: 'Zero', reports: 1 }, 'named, no date');
  assert.deepEqual(archive.seasons.at(-1), { season: 'Other', reports: 1 }, 'no date: last');
  assert.equal(
    archive.seasons.some((/** @type {any} */ s) => s.season === '1999'),
    false,
    'nothing of another club',
  );

  const one = (await nwr.get('/reports?season=2004')).body.reports;
  assert.equal(one.length, 10);
  assert.deepEqual(
    one.slice(0, 2).map((/** @type {any} */ r) => r.eventNumber),
    [10, 9],
    'latest event first',
  );
  assert.equal((await nwr.get('/reports?season=2003')).body.reports[0].id, 'noSeason1');
  assert.deepEqual((await nwr.get('/reports?season=1999')).body.reports, []);
  assert.equal((await nwr.get('/reports?season=')).status, 400);
  assert.equal((await apiClient(url).get('/reports/seasons')).status, 404);
});

test('a posted RM 2.3 sheet is read back into rows, and null when it can’t be', async (t) => {
  const { url, a, b, addReport } = await setup(t);
  await addReport(a.club.id, 'nwrSheet1', rm2Sheet({ entries: SAMPLE_ENTRIES }));
  await addReport(a.club.id, 'nwrOther1', '<h1>Hand-made results</h1>');
  await addReport(b.club.id, 'oregSheet1', rm2Sheet({ entries: SAMPLE_ENTRIES }));
  const nwr = apiClient(url, { host: 'nwr.axti.test' });

  const res = await nwr.get('/reports/nwrSheet1/sheet');
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.sheet.participants.map((/** @type {any} */ p) => [p.firstName, p.rankOverall]),
    [
      ['Ada Lovelace', 1],
      ['Grace Hopper', 2],
      ['Tom & Jerry #2', 3],
    ],
  );
  assert.equal(res.body.sheet.runs.length, 8);
  const again = await nwr.get('/reports/nwrSheet1/sheet');
  assert.deepEqual(again.body, res.body, 'the same from memory');

  assert.deepEqual((await nwr.get('/reports/nwrOther1/sheet')).body, { sheet: null });
  assert.equal((await nwr.get('/reports/oregSheet1/sheet')).status, 404, 'another club’s');
  assert.equal((await nwr.get('/reports/nope12345/sheet')).status, 404);
  assert.equal((await nwr.get('/reports/..%2Fx/sheet')).status, 400);
});

test('the platform lists today’s events, recent reports and active clubs', async (t) => {
  const { url, db, a, b, addReport } = await setup(t);
  const today = dayIn(Date.now(), a.club.timeZone);
  const client = rm(url, a.key);
  await client.full(randomUUID(), 5, [], { ...EVENT, date: today, name: 'Today Points' });
  await client.full(randomUUID(), 6, [], { ...EVENT, date: '2020-01-01', name: 'Old one' });
  await addReport(a.club.id, 'nwrReport1', '<h1>x</h1>');
  await addReport(b.club.id, 'oregReport1', '<h1>y</h1>');
  const platform = apiClient(url);

  const todays = (await platform.get('/live/today')).body.events;
  assert.deepEqual(
    todays.map((/** @type {any} */ e) => [e.club.slug, e.name]),
    [['nwr', 'Today Points']],
  );
  assert.match(todays[0].url, /^http:\/\/nwr\.axti\.test(:\d+)?\/e\/[a-z0-9-]+$/);

  const week = (await platform.get('/live/results?days=7&limit=5')).body;
  const recent = week.reports;
  assert.equal(week.total, 2);
  assert.deepEqual(recent.map((/** @type {any} */ r) => r.club.slug).sort(), ['nwr', 'oreg']);
  assert.match(recent[0].url, /\/results\/[A-Za-z0-9]+$/);

  // An old report drops out of the week's list but stays in the latest 20.
  db.prepare("UPDATE reports SET updated_at = 0 WHERE id = 'oregReport1'").run();
  assert.equal((await platform.get('/live/results?days=7&limit=5')).body.reports.length, 1);
  assert.equal((await platform.get('/live/results')).body.reports.length, 2);

  // The week's total isn't capped by the five tiles.
  for (let i = 0; i < 6; i++) {
    reportsRepo(db).save({
      id: `nwrExtra${i}`,
      clubId: a.club.id,
      rmEventId: randomUUID(),
      name: `Extra ${i}`,
      season: '2026',
      eventNumber: 10 + i,
      eventDate: '2026-06-01',
      storageKey: `reports/extra${i}`,
      size: 1,
    });
  }
  const capped = (await platform.get('/live/results?days=7&limit=5')).body;
  assert.equal(capped.reports.length, 5);
  assert.equal(capped.total, 7);
  db.prepare("DELETE FROM reports WHERE id LIKE 'nwrExtra%'").run();

  const clubs = (await platform.get('/live/clubs')).body.clubs;
  assert.deepEqual(
    clubs.map((/** @type {any} */ c) => c.slug),
    ['nwr', 'oreg'],
  );

  // A suspended club drops out of every list.
  clubsRepo(db).setStatus(b.club.id, 'suspended');
  assert.deepEqual(
    (await platform.get('/live/results')).body.reports.map((/** @type {any} */ r) => r.club.slug),
    ['nwr'],
  );
  assert.deepEqual(
    (await platform.get('/live/clubs')).body.clubs.map((/** @type {any} */ c) => c.slug),
    ['nwr'],
  );
  assert.equal((await apiClient(url, { host: 'nwr.axti.test' }).get('/live/today')).status, 404);
});
