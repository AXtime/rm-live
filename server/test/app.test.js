// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../src/api/errors.js';
import { createApp, logPath } from '../src/app.js';
import { listen } from './helpers/http.js';
import { memoryLogger } from './helpers/log.js';
import { tempDir } from './helpers/tmp.js';

const CLUBS = {
  nwr: {
    id: 1,
    slug: 'nwr',
    name: 'Northwest Region',
    shortName: 'NWR',
    website: 'https://nwr.example.org',
    nationalBody: 'SCCA',
  },
};

/**
 * @param {import('node:test').TestContext} t
 * @param {Partial<Parameters<typeof createApp>[0]>} [deps]
 */
async function start(t, deps = {}) {
  const log = memoryLogger();
  const app = createApp({
    log,
    version: '9.9.9-test',
    baseDomain: 'axti.me',
    webDist: tempDir(t),
    findClub: (slug) => CLUBS[slug] ?? null,
    ...deps,
  });
  return { base: await listen(t, app), log };
}

/**
 * fetch() won't let a test set the Host header, so send requests with node:http instead.
 * @param {string} base
 * @param {string} urlPath
 * @param {string} host
 * @param {{ method?: string, headers?: Record<string, string>, body?: string }} [options]
 * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, text: string }>}
 */
async function hostRequest(base, urlPath, host, { method = 'GET', headers = {}, body } = {}) {
  const { request } = await import('node:http');
  const url = new URL(urlPath, base);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method,
        headers: { ...headers, host },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

test('GET /api/v1/health reports status, version, uptime and db info', async (t) => {
  let now = 1_000_000;
  const { base } = await start(t, {
    clock: () => now,
    getDbInfo: () => ({ path: '/data/rmlive.db', schemaVersion: 1 }),
  });
  now += 61_500;
  const res = await fetch(`${base}/api/v1/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), {
    status: 'ok',
    version: '9.9.9-test',
    node: process.version,
    uptimeSec: 61,
    db: { path: '/data/rmlive.db', schemaVersion: 1 },
  });
});

test('every response carries the security headers', async (t) => {
  const { base } = await start(t);
  const res = await fetch(`${base}/api/v1/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('API calls and page loads count toward a cap per address', async (t) => {
  const webDist = tempDir(t);
  writeFileSync(path.join(webDist, 'index.html'), '<!doctype html><title>x</title>');
  const { base } = await start(t, { webDist });
  const api = await fetch(`${base}/api/v1/health`);
  assert.match(api.headers.get('ratelimit-policy') ?? '', /q=2400/);
  const unknown = await fetch(`${base}/api/nothing-here`);
  assert.match(unknown.headers.get('ratelimit-policy') ?? '', /q=2400/, 'all of /api');
  const page = await hostRequest(base, '/events', 'live.axti.me');
  assert.equal(page.status, 200);
  assert.match(String(page.headers['ratelimit-policy'] ?? ''), /q=1200/);
});

test('GET /api/v1/site says which site the host is', async (t) => {
  const { base } = await start(t);
  const platform = await hostRequest(base, '/api/v1/site', 'live.axti.me');
  assert.equal(platform.status, 200);
  const source = { url: 'https://github.com/AXtime/rm-live', version: '9.9.9-test' };
  assert.deepEqual(JSON.parse(platform.text), {
    kind: 'platform',
    name: 'RM Live',
    source,
    contact: null,
    humanCheck: null,
  });

  const club = await hostRequest(base, '/api/v1/site', 'nwr.axti.me');
  assert.equal(club.status, 200);
  assert.deepEqual(JSON.parse(club.text), {
    kind: 'club',
    // What the club home's masthead shows; nothing from the club's private record.
    club: {
      name: 'Northwest Region',
      slug: 'nwr',
      shortName: 'NWR',
      website: 'https://nwr.example.org',
      nationalBody: 'SCCA',
    },
    // The header's way back to the platform: an absolute link, since `/` stays on the club.
    platformHome: 'http://live.axti.me/',
    source,
    contact: null,
    humanCheck: null,
  });

  const unknown = await hostRequest(base, '/api/v1/site', 'nobody.axti.me');
  assert.equal(unknown.status, 404);
  assert.equal(JSON.parse(unknown.text).error.code, 'not_found');
  // The source link still works there, for the footer.
  const where = await hostRequest(base, '/api/v1/source', 'nobody.axti.me');
  assert.equal(where.status, 200);
  assert.deepEqual(JSON.parse(where.text), source);
});

test('hosts outside the base domain, deeper names and reserved names get a plain 404', async (t) => {
  const { base } = await start(t);
  for (const host of ['example.com', 'a.nwr.axti.me', 'api.axti.me']) {
    const res = await hostRequest(base, '/api/v1/health', host);
    assert.equal(res.status, 404, host);
    assert.equal(res.headers['x-robots-tag'], 'noindex', host);
    assert.equal(res.text, 'Not found\n', host);
  }
});

test('the web app is served for platform and club hosts; an unknown club gets it as a noindex 404', async (t) => {
  const webDist = tempDir(t);
  writeFileSync(path.join(webDist, 'index.html'), '<!doctype html><title>RM Live</title>');
  const { base } = await start(t, { webDist });
  const platform = await hostRequest(base, '/some/page', 'live.axti.me');
  assert.equal(platform.status, 200);
  assert.match(platform.text, /RM Live/);
  const club = await hostRequest(base, '/', 'nwr.axti.me');
  assert.equal(club.status, 200);
  assert.equal(club.headers['x-robots-tag'], undefined);
  const unknown = await hostRequest(base, '/', 'nobody.axti.me');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.headers['x-robots-tag'], 'noindex');
  assert.match(unknown.text, /RM Live/);
  // Asking for the file by name doesn't get around it.
  const byName = await hostRequest(base, '/index.html', 'nobody.axti.me');
  assert.equal(byName.status, 404);
  assert.equal(byName.headers['x-robots-tag'], 'noindex');
});

test('only a club’s embed pages may be framed by other sites', async (t) => {
  const webDist = tempDir(t);
  writeFileSync(path.join(webDist, 'index.html'), '<!doctype html><title>RM Live</title>');
  const { base } = await start(t, { webDist });
  for (const [host, p] of [
    ['nwr.axti.me', '/embed'],
    ['nwr.axti.me', '/embed/e/2027-04-11-points-3'],
  ]) {
    const res = await hostRequest(base, p, host);
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-frame-options'], undefined, p);
    assert.match(String(res.headers['content-security-policy']), /frame-ancestors \*/);
    assert.match(String(res.headers['content-security-policy']), /default-src 'self'/);
  }
  for (const [host, p] of [
    ['nwr.axti.me', '/'],
    ['nwr.axti.me', '/embedded'],
    ['nwr.axti.me', '/embed/anything'],
    ['nwr.axti.me', '/embed/e/x/y'],
    ['nwr.axti.me', '/embed/e/Bad_Path'],
    ['nwr.axti.me', '/club/admin'],
    ['live.axti.me', '/embed'],
    ['nobody.axti.me', '/embed'],
  ]) {
    const res = await hostRequest(base, p, host);
    assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN', `${host}${p}`);
    assert.match(String(res.headers['content-security-policy']), /frame-ancestors 'self'/);
  }
});

test('without a build, pages answer 503 with how to build', async (t) => {
  const { base } = await start(t);
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /npm run build/);
});

test('unknown /api routes return a 404 JSON error, not the web app', async (t) => {
  const { base } = await start(t);
  for (const url of ['/api/v1/nope', '/api/other']) {
    const res = await fetch(`${base}${url}`);
    assert.equal(res.status, 404, url);
    assert.deepEqual(await res.json(), {
      error: { code: 'not_found', message: 'No such API endpoint' },
    });
  }
});

test('writes must be JSON, and errors never leak details', async (t) => {
  const { base, log } = await start(t, {
    mountApi(api) {
      api.post('/boom', () => {
        throw new Error('secret detail');
      });
      api.post('/teapot', () => {
        throw new HttpError('conflict', 'Already there');
      });
    },
  });
  const form = await fetch(`${base}/api/v1/boom`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'a=1',
  });
  assert.equal(form.status, 415);
  for (const type of ['application/jsonp', 'application/json-seq', 'text/json']) {
    const other = await fetch(`${base}/api/v1/teapot`, {
      method: 'POST',
      headers: { 'content-type': type },
      body: '{}',
    });
    assert.equal(other.status, 415, type);
  }
  const withCharset = await fetch(`${base}/api/v1/teapot`, {
    method: 'POST',
    headers: { 'content-type': 'Application/JSON; charset=utf-8' },
    body: '{}',
  });
  assert.equal(withCharset.status, 409);
  // Only RM's pairing poll with its bearer secret may skip JSON (RM 3.0.0-alpha.5 sends none);
  // a bearer token elsewhere, or a bearer header with no token, doesn't.
  const elsewhere = await fetch(`${base}/api/v1/teapot`, {
    method: 'POST',
    headers: { authorization: 'Bearer some-token' },
  });
  assert.equal(elsewhere.status, 415);
  const emptyBearer = await fetch(`${base}/api/v1/link/poll`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' },
  });
  assert.equal(emptyBearer.status, 415);

  const boom = await fetch(`${base}/api/v1/boom`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(boom.status, 500);
  const text = await boom.text();
  assert.doesNotMatch(text, /secret detail|at /);
  assert.deepEqual(JSON.parse(text), {
    error: { code: 'internal', message: 'Something went wrong on the server' },
  });
  assert.ok(log.lines.some((line) => line.includes('secret detail')));

  const conflict = await fetch(`${base}/api/v1/teapot`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(conflict.status, 409);

  const bad = await fetch(`${base}/api/v1/teapot`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  });
  assert.equal(bad.status, 400);
});

test('logPath drops the query string, which can hold keys and emails', () => {
  assert.equal(
    logPath(/** @type {any} */ ({ originalUrl: '/api/olr?cloudkey=abc' })),
    '/api/olr?…',
  );
  assert.equal(logPath(/** @type {any} */ ({ originalUrl: '/api/v1/site' })), '/api/v1/site');
});
