// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTurnstile, SITEVERIFY_URL } from '../../src/auth/turnstile.js';

/**
 * A Turnstile check whose calls to Cloudflare are answered by `answer`.
 * @param {(body: URLSearchParams) => any} answer Returns the JSON, or throws for a network error.
 * @param {number} [status]
 */
function withAnswer(answer, status = 200) {
  /** @type {{ url: string, body: URLSearchParams }[]} */
  const calls = [];
  /** @type {string[]} */
  const warnings = [];
  const check = createTurnstile({
    siteKey: 'site-key',
    secret: 'secret-key',
    baseDomain: 'axti.me',
    log: { warn: (msg) => warnings.push(msg) },
    fetch: /** @type {any} */ (
      async (/** @type {string} */ url, /** @type {any} */ init) => {
        calls.push({ url, body: init.body });
        const json = answer(init.body);
        return {
          status,
          json: async () => {
            if (typeof json === 'string') throw new SyntaxError('not JSON');
            return json;
          },
        };
      }
    ),
  });
  return { check, calls, warnings };
}

test('a good answer from one of our hosts passes, and the secret, token and address are sent', async () => {
  const { check, calls } = withAnswer(() => ({ success: true, hostname: 'live.axti.me' }));
  assert.equal(await check.verify('token-1', '203.0.113.9'), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SITEVERIFY_URL);
  assert.equal(calls[0].body.get('secret'), 'secret-key');
  assert.equal(calls[0].body.get('response'), 'token-1');
  assert.equal(calls[0].body.get('remoteip'), '203.0.113.9');
  assert.equal(check.siteKey, 'site-key');
});

test('a club address counts as ours; another site using our public key does not', async () => {
  for (const [hostname, ok] of /** @type {const} */ ([
    ['axti.me', true],
    ['scca-sfr.axti.me', true],
    ['LIVE.AXTI.ME', true],
    ['evil-axti.me', false],
    ['axti.me.example.com', false],
    [undefined, false],
  ])) {
    const { check } = withAnswer(() => ({ success: true, hostname }));
    assert.equal(await check.verify('t', ''), ok, String(hostname));
  }
});

test('a clear no is refused, and a missing or huge token never reaches Cloudflare', async () => {
  const { check, calls } = withAnswer(() => ({
    success: false,
    'error-codes': ['invalid-input-response'],
  }));
  assert.equal(await check.verify('bad', ''), false);
  assert.equal(await check.verify('', ''), false);
  assert.equal(await check.verify('x'.repeat(2049), ''), false);
  assert.equal(calls.length, 1);
});

test('Cloudflare unreachable or unreadable lets the form through with a warning', async () => {
  const down = withAnswer(() => {
    throw new TypeError('fetch failed');
  });
  assert.equal(await down.check.verify('t', ''), true);
  assert.equal(down.warnings.length, 1);

  const odd = withAnswer(() => '<html>');
  assert.equal(await odd.check.verify('t', ''), true);
  assert.equal(odd.warnings.length, 1);
});

test('Cloudflare 5xx or its own internal-error lets the form through; a 429 never does', async () => {
  const busy = withAnswer(() => '<html>503</html>', 503);
  assert.equal(await busy.check.verify('t', ''), true);
  const internal = withAnswer(() => ({ success: false, 'error-codes': ['internal-error'] }));
  assert.equal(await internal.check.verify('t', ''), true);
  const slowDown = withAnswer(() => '<html>429</html>', 429);
  assert.equal(await slowDown.check.verify('t', ''), false);
  const mixed = withAnswer(() => ({
    success: false,
    'error-codes': ['internal-error', 'invalid-input-response'],
  }));
  assert.equal(await mixed.check.verify('t', ''), false);
});

test('an outage is logged once a minute, not on every form', async () => {
  const down = withAnswer(() => {
    throw new TypeError('fetch failed');
  });
  await down.check.verify('a', '');
  await down.check.verify('b', '');
  assert.equal(down.warnings.length, 1);
});
