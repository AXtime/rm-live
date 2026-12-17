// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBytes, formatUptime, todoItems } from '../../src/domain/siteOverview.js';

const NOW = Date.UTC(2027, 3, 11, 12);
const HOUR = 60 * 60 * 1000;

/** @param {any} [over] @returns {import('../../src/api/siteAdmin.js').SiteOverview} */
function overview(over = {}) {
  return {
    todo: { approvals: 0, photoReports: 0, clubsWithoutAdmin: [], unclaimedOldBackups: 0 },
    clubs: { active: 3, pending: 0, unclaimed: 31, suspended: 0 },
    accounts: { total: 9, confirmed: 5, siteAdmins: 2, disabled: 0, oldSiteWaiting: 4 },
    data: { events: 12, backupBytes: 0, photoBytes: 0, photoBackupBytes: 0 },
    ...over,
    server: {
      version: '0.1.0',
      node: 'v24.0.0',
      uptimeSec: 60,
      schemaVersion: 21,
      dbBytes: 1,
      walBytes: 0,
      diskFreeBytes: 1,
      mail: 'ses',
      storage: 's3',
      photos: true,
      nightly: true,
      lastNightly: {
        startedAt: NOW - 2 * HOUR,
        finishedAt: 0,
        copyKey: 'k',
        copyBytes: 1,
        problems: [],
      },
      lastCopy: {
        startedAt: NOW - 2 * HOUR,
        finishedAt: 0,
        copyKey: 'k',
        copyBytes: 1,
        problems: [],
      },
      ...over.server,
    },
  };
}

test('nothing to do when all is well', () => {
  assert.deepEqual(todoItems(overview(), NOW), []);
});

test('waiting work links to where it is done; broken things come first', () => {
  const items = todoItems(
    overview({
      todo: {
        approvals: 2,
        photoReports: 1,
        clubsWithoutAdmin: [{ slug: 'a', name: 'Alpha' }],
        unclaimedOldBackups: 1,
      },
      server: { lastCopy: { startedAt: NOW - 40 * HOUR } },
    }),
    NOW,
  );
  assert.deepEqual(items, [
    { text: 'The last nightly database copy was 40 hours ago', urgent: true },
    { text: '2 clubs are waiting for approval', to: '/admin/clubs' },
    { text: 'No Admin: Alpha', to: '/admin/clubs' },
    { text: '1 reported photo is waiting for clubs to look' },
    { text: '1 backup from the old site not claimed', to: '/admin/storage' },
  ]);
});

test('nightly problems, no copy yet, mail not sent and a lone site admin are flagged', () => {
  const items = todoItems(
    overview({
      accounts: { total: 1, confirmed: 1, siteAdmins: 1, disabled: 0, oldSiteWaiting: 0 },
      server: {
        mail: 'log',
        lastNightly: { startedAt: NOW, problems: ['The nightly database copy failed: x'] },
        lastCopy: null,
      },
    }),
    NOW,
  );
  assert.deepEqual(
    items.map((i) => i.text),
    [
      'The nightly database copy failed: x',
      'No nightly database copy has been made yet',
      'Email is going to the server’s mail folder, not SES: nobody gets mail',
      'Only one site admin: add another, so one can undo the other’s mistakes',
    ],
  );
});

test('no site admin at all is urgent, not "only one"', () => {
  const items = todoItems(
    overview({
      accounts: { total: 0, confirmed: 0, siteAdmins: 0, disabled: 0, oldSiteWaiting: 0 },
    }),
    NOW,
  );
  assert.deepEqual(items, [
    {
      text: 'No site admin can log in: make one on the server (npm run db -- site-admin)',
      urgent: true,
    },
  ]);
});

test('no nightly copy is expected with files on disk', () => {
  const items = todoItems(overview({ server: { nightly: false, lastCopy: null } }), NOW);
  assert.deepEqual(items, []);
});

test('sizes and uptime read as people say them', () => {
  assert.equal(formatBytes(null), '—');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(5 * 1024 ** 2), '5.0 MB');
  assert.equal(formatBytes(3.25 * 1024 ** 3), '3.3 GB');
  assert.equal(formatUptime(59), '0 min');
  assert.equal(formatUptime(3 * 3600 + 120), '3 h 2 min');
  assert.equal(formatUptime(2 * 86400 + 5 * 3600), '2 d 5 h');
});
