// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clubToday } from '../../src/domain/clubDay.js';

test('clubToday uses the club’s time zone and falls back to the device’s', () => {
  const now = new Date('2027-04-11T05:00:00Z');
  assert.equal(clubToday('America/Los_Angeles', now), '2027-04-10');
  assert.equal(clubToday('Europe/London', now), '2027-04-11');
  assert.match(clubToday('Mars/Base', now), /^\d{4}-\d{2}-\d{2}$/);
});
