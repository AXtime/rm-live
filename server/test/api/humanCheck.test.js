// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HUMAN_CHECKED_ROUTES } from '../../src/app.js';
import { apiClient } from '../helpers/client.js';
import { startTestServer } from '../helpers/server.js';

const PASSWORD = 'a long test password';

/** A Turnstile check that passes only the token `good`, and notes what it was asked. */
function fakeCheck() {
  /** @type {{ token: string, ip: string }[]} */
  const asked = [];
  return {
    asked,
    check: {
      siteKey: 'test-site-key',
      /** @param {string} token @param {string} ip */
      verify: async (token, ip) => {
        asked.push({ token, ip });
        return token === 'good';
      },
    },
  };
}

test('with Turnstile on, each checked form needs a good answer before anything else happens', async (t) => {
  const { asked, check } = fakeCheck();
  const { url, sent } = await startTestServer(t, {}, { humanCheck: check });
  const api = apiClient(url);
  const bodies = {
    '/auth/signup': { name: 'Pat', email: 'pat@example.com', password: PASSWORD },
    '/auth/login': { email: 'pat@example.com', password: PASSWORD },
    '/auth/password-reset': { email: 'pat@example.com' },
    '/auth/claim-account': { email: 'pat@example.com' },
    '/club/invitations/accept-new': { token: 'x'.repeat(43), name: 'Pat', password: PASSWORD },
  };
  assert.deepEqual(Object.keys(bodies), HUMAN_CHECKED_ROUTES);
  for (const [path, body] of Object.entries(bodies)) {
    for (const headers of [{}, { 'x-turnstile-token': 'bad' }]) {
      const res = await api.post(path, body, headers);
      assert.equal(res.status, 403, `${path} ${JSON.stringify(headers)}`);
      assert.equal(res.body.error.code, 'forbidden');
      assert.ok(res.body.error.fields.humanCheck);
    }
  }
  assert.equal(sent.length, 0, 'no mail went out for a refused form');

  const ok = await api.post('/auth/signup', bodies['/auth/signup'], {
    'x-turnstile-token': 'good',
  });
  assert.equal(ok.status, 202);
  assert.equal(sent.length, 1);
  assert.equal(asked.at(-1)?.token, 'good');
  assert.equal(asked.at(-1)?.ip, '127.0.0.1');
});

test('with Turnstile on, /site gives the site key and pages allow its script and frame', async (t) => {
  const { check } = fakeCheck();
  const { url } = await startTestServer(t, {}, { humanCheck: check });
  const site = await apiClient(url).get('/site');
  assert.deepEqual(site.body.humanCheck, { siteKey: 'test-site-key' });
  const csp = String(site.headers['content-security-policy']);
  assert.match(csp, /script-src 'self' https:\/\/challenges\.cloudflare\.com/);
  assert.match(
    csp,
    /frame-src 'self' https:\/\/challenges\.cloudflare\.com/,
    'same-origin report frames still load',
  );
});

test('with Turnstile off, the forms work without it and pages allow no outside script', async (t) => {
  const { url } = await startTestServer(t);
  const api = apiClient(url);
  const site = await api.get('/site');
  assert.equal(site.body.humanCheck, null);
  assert.doesNotMatch(String(site.headers['content-security-policy']), /challenges/);
  const res = await api.post('/auth/password-reset', { email: 'pat@example.com' });
  assert.equal(res.status, 202);
});

test('the site key and secret are set together or not at all', async (t) => {
  await assert.rejects(
    startTestServer(t, { RMLIVE_TURNSTILE_SITE_KEY: 'only-the-site-key' }),
    /RMLIVE_TURNSTILE_SITE_KEY and RMLIVE_TURNSTILE_SECRET/,
  );
});

test('one address can ask for a Turnstile check only so often', async (t) => {
  const { asked, check } = fakeCheck();
  const { url } = await startTestServer(t, {}, { humanCheck: check });
  const api = apiClient(url);
  /** @type {number[]} */
  const statuses = [];
  for (let i = 0; i < 31; i++) {
    const res = await api.post(
      '/auth/password-reset',
      { email: 'pat@example.com' },
      { 'x-turnstile-token': 'bad' },
    );
    statuses.push(res.status);
  }
  assert.deepEqual(statuses.slice(0, 30), Array(30).fill(403));
  assert.equal(statuses[30], 429);
  assert.equal(asked.length, 30, 'the 31st never reached Cloudflare');
});
