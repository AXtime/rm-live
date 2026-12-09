// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRateLimiter } from '../../src/auth/rateLimit.js';

test('allows `limit` actions per window per key, then says how long to wait', () => {
  let now = 0;
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000, clock: () => now });
  assert.deepEqual(limiter.hit('a'), { allowed: true, retryAfterMs: 0 });
  assert.deepEqual(limiter.hit('a'), { allowed: true, retryAfterMs: 0 });
  now = 400;
  assert.deepEqual(limiter.hit('a'), { allowed: false, retryAfterMs: 600 });
  assert.equal(limiter.hit('b').allowed, true, 'keys are separate');
  now = 1000;
  assert.equal(limiter.hit('a').allowed, true, 'a new window starts');
});

test('keeps at most maxEntries keys, dropping the oldest', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 1000, clock: () => 0, maxEntries: 2 });
  limiter.hit('a');
  limiter.hit('b');
  limiter.hit('c');
  assert.equal(limiter.hit('a').allowed, true, 'a was dropped, so it starts again');
  assert.equal(limiter.hit('c').allowed, false);
});
