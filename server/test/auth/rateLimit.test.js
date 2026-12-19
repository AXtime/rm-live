// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { toErrorResponse } from '../../src/app.js';
import { addressLimit, createRateLimiter } from '../../src/auth/rateLimit.js';
import { listen } from '../helpers/http.js';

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

test('addressLimit answers 429 in our error shape once an address uses up its window', async (t) => {
  const app = express();
  app.use(addressLimit({ limit: 2, windowMs: 60 * 1000 }));
  app.get('/x', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(
    /**
     * @param {unknown} err
     * @param {import('express').Request} _req
     * @param {import('express').Response} res
     * @param {import('express').NextFunction} _next
     */
    (err, _req, res, _next) => {
      const { status, body } = toErrorResponse(err);
      res.status(status).json(body);
    },
  );
  const base = await listen(t, app);
  assert.equal((await fetch(`${base}/x`)).status, 200);
  const second = await fetch(`${base}/x`);
  assert.equal(second.status, 200);
  assert.match(second.headers.get('ratelimit-policy') ?? '', /q=2/);
  const third = await fetch(`${base}/x`);
  assert.equal(third.status, 429);
  assert.equal(/** @type {any} */ (await third.json()).error.code, 'validation');
});

test('addressLimit for pages answers 429 as plain text; keyOf counts apart from the address', async (t) => {
  const app = express();
  app.use(
    addressLimit({
      limit: 1,
      windowMs: 60 * 1000,
      page: true,
      keyOf: (req) => (req.path === '/free' ? 'free' : null),
    }),
  );
  app.get(['/x', '/free'], (_req, res) => {
    res.send('ok');
  });
  const base = await listen(t, app);
  assert.equal((await fetch(`${base}/x`)).status, 200);
  const limited = await fetch(`${base}/x`);
  assert.equal(limited.status, 429);
  assert.match(limited.headers.get('content-type') ?? '', /^text\/plain/);
  assert.match(await limited.text(), /Too many requests/);
  assert.equal((await fetch(`${base}/free`)).status, 200, 'its own count');
  assert.equal((await fetch(`${base}/free`)).status, 429, 'with the same cap');
});
