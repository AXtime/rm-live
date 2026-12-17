// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionLabel, countAccounts, filterAccounts } from '../../src/domain/siteAccounts.js';

/** @param {Partial<import('../../src/api/siteAdmin.js').SiteUser>} over */
function user(over) {
  return {
    id: 1,
    email: 'a@example.com',
    name: 'A',
    emailVerifiedAt: 1,
    isSiteAdmin: false,
    disabled: false,
    lastLoginAt: null,
    createdAt: 1,
    oldSite: false,
    clubs: [],
    ...over,
  };
}

const USERS = [
  user({ id: 1, name: 'Boss', email: 'boss@example.com', isSiteAdmin: true }),
  user({ id: 2, name: 'New', email: 'new@example.com', emailVerifiedAt: null }),
  user({ id: 3, name: 'Old', email: 'old@example.com', emailVerifiedAt: null, oldSite: true }),
  user({ id: 4, name: 'Back', email: 'back@example.com', oldSite: true }),
  user({ id: 5, name: 'Gone', email: 'gone@example.com', disabled: true }),
];

test('each filter shows its accounts; old-site ones not back are kept apart', () => {
  const ids = (/** @type {any} */ f, s = '') => filterAccounts(USERS, f, s).map((u) => u.id);
  assert.deepEqual(ids('all'), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids('siteAdmins'), [1]);
  assert.deepEqual(ids('unconfirmed'), [2]);
  assert.deepEqual(ids('oldSite'), [3]);
  assert.deepEqual(ids('disabled'), [5]);
  assert.deepEqual(ids('all', ' BACK@ '), [4]);
  assert.deepEqual(ids('oldSite', 'boss'), []);
  assert.deepEqual(ids('nonsense'), [1, 2, 3, 4, 5]);
});

test('counts per filter', () => {
  assert.deepEqual(countAccounts(USERS), {
    all: 5,
    siteAdmins: 1,
    unconfirmed: 1,
    disabled: 1,
    oldSite: 1,
  });
});

test('history actions read as words, unknown ones as they are', () => {
  assert.equal(actionLabel('user.email_changed'), 'Email address changed');
  assert.equal(actionLabel('club.updated'), 'club.updated');
});
