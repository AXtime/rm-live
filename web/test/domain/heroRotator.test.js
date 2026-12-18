// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SWIPE_PX, stepSlide, swipeStep } from '../../src/domain/heroRotator.js';

test('stepSlide moves forward and back, wrapping round both ends', () => {
  for (const [index, delta, count, want] of [
    [0, 1, 2, 1],
    [1, 1, 2, 0],
    [0, -1, 2, 1],
    [2, 1, 3, 0],
    [1, -3, 3, 1],
    [0, 1, 1, 0],
    [0, 1, 0, 0],
  ]) {
    assert.equal(stepSlide(index, delta, count), want, `${index} + ${delta} of ${count}`);
  }
});

test('swipeStep reads a sideways swipe and ignores short or scrolling moves', () => {
  assert.equal(swipeStep(-SWIPE_PX, 0), 1);
  assert.equal(swipeStep(SWIPE_PX + 20, 10), -1);
  assert.equal(swipeStep(-(SWIPE_PX - 1), 0), 0);
  assert.equal(swipeStep(-60, 80), 0);
  assert.equal(swipeStep(60, -60), 0);
});
