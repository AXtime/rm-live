// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  announcementKey,
  runGroupOnCourse,
  splitAnnouncements,
} from '../../src/domain/announcements.js';

/** @param {number} id @param {number} at @param {number} showUntil */
const message = (id, at, showUntil) => ({ id, text: `m${id}`, runGroupId: null, at, showUntil });

test('the two newest current messages are news, the rest go in the list', () => {
  const items = [
    message(4, 400, 900),
    message(3, 300, 900),
    message(2, 200, 900),
    message(1, 100, 500),
  ];
  const ids = (/** @type {Set<string>} */ closed, now = 600) => {
    const { news, earlier } = splitAnnouncements(items, now, closed);
    return [news.map((a) => a.id), earlier.map((a) => a.id)];
  };
  assert.deepEqual(ids(new Set()), [
    [4, 3],
    [2, 1],
  ]);
  // Closing one makes room for the next; the closed one stays in the list.
  assert.deepEqual(ids(new Set([announcementKey(items[0])])), [
    [3, 2],
    [4, 1],
  ]);
  // On its last moment a message's time is up.
  assert.deepEqual(ids(new Set(), 900), [[], [4, 3, 2, 1]]);
});

test('a used-again id is another message: closing the old one doesn’t close it', () => {
  const closed = new Set([announcementKey(message(7, 100, 900))]);
  assert.equal(splitAnnouncements([message(7, 500, 900)], 600, closed).news.length, 1);
});

test('the run group on course, when RM names one the event still has', () => {
  const blue = { id: 2, name: 'Blue', color: 'blue', label: 'B' };
  assert.deepEqual(runGroupOnCourse({ currentRunGroupId: 2, runGroups: [blue] }), blue);
  assert.equal(runGroupOnCourse({ currentRunGroupId: 3, runGroups: [blue] }), null);
  assert.equal(runGroupOnCourse({ currentRunGroupId: null, runGroups: [blue] }), null);
  assert.equal(runGroupOnCourse({ runGroups: [blue] }), null);
  assert.equal(runGroupOnCourse(null), null);
});
