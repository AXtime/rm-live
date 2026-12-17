// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clubState, countClubs, filterClubs } from '../../src/domain/siteClubs.js';

/** @param {any} over @returns {any} */
const club = (over) => ({
  name: 'X',
  shortName: 'X',
  slug: 'x',
  status: 'active',
  unclaimed: false,
  ...over,
});

const CLUBS = [
  club({ slug: 'nwr', name: 'Northwest Region' }),
  club({ slug: 'new', status: 'pending' }),
  club({ slug: 'old', status: 'pending', unclaimed: true }),
  club({ slug: 'gone', status: 'suspended' }),
];

test('each tab shows its clubs; unclaimed ones are not waiting for approval', () => {
  const slugs = (/** @type {any} */ f, s = '') => filterClubs(CLUBS, f, s).map((c) => c.slug);
  assert.deepEqual(slugs('active'), ['nwr']);
  assert.deepEqual(slugs('waiting'), ['new']);
  assert.deepEqual(slugs('unclaimed'), ['old']);
  assert.deepEqual(slugs('suspended'), ['gone']);
  assert.deepEqual(slugs('all', 'northwest'), ['nwr']);
  assert.deepEqual(countClubs(CLUBS), {
    active: 1,
    waiting: 1,
    unclaimed: 1,
    suspended: 1,
    all: 4,
  });
});

test('states read as words', () => {
  assert.equal(clubState(CLUBS[1]), 'waiting for approval');
  assert.equal(clubState(CLUBS[2]), 'unclaimed, from the old site');
  assert.equal(clubState(CLUBS[3]), 'suspended');
});
