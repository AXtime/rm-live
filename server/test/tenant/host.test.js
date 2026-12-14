// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAvailableShape, isSlugShape, parseHost } from '../../src/tenant/host.js';
import { RESERVED_SLUGS } from '../../src/tenant/reserved.js';

test('parseHost: platform hosts', () => {
  for (const host of [
    'axti.me',
    'live.axti.me',
    'www.axti.me',
    'LIVE.AXTI.ME:443',
    'axti.me.',
    '127.0.0.1:3000',
    '[::1]:3000',
    '::1',
  ]) {
    assert.deepEqual(parseHost(host, 'axti.me'), { kind: 'platform' }, host);
  }
  assert.deepEqual(parseHost('live.localhost:5173', 'localhost'), { kind: 'platform' });
  assert.deepEqual(parseHost('localhost:3000', 'localhost'), { kind: 'platform' });
});

test('parseHost: one label on the base domain is a club slug', () => {
  assert.deepEqual(parseHost('nwr.axti.me', 'axti.me'), { kind: 'club', slug: 'nwr' });
  assert.deepEqual(parseHost('NW-Region.axti.me:443', 'axti.me'), {
    kind: 'club',
    slug: 'nw-region',
  });
  assert.deepEqual(parseHost('nwr.localhost:5173', 'localhost'), { kind: 'club', slug: 'nwr' });
});

test('parseHost: everything else is invalid', () => {
  const cases = [
    undefined,
    '',
    'example.com',
    'evilaxti.me',
    'a.b.axti.me',
    'api.axti.me',
    'mail.axti.me',
    'xn--nwr-abc.axti.me',
    'ab.axti.me',
    '-nwr.axti.me',
    'nwr-.axti.me',
    'nw--r.axti.me',
    'nwr_club.axti.me',
  ];
  for (const host of cases) {
    assert.deepEqual(parseHost(host, 'axti.me'), { kind: 'invalid' }, String(host));
  }
});

test('slug shape: 3 to 30 characters, a-z 0-9 and single inner hyphens', () => {
  for (const ok of ['nwr', 'nw-region', 'a1b', 'x'.repeat(30)]) assert.ok(isSlugShape(ok), ok);
  for (const bad of [
    'ab',
    'x'.repeat(31),
    'NWR',
    'nw_r',
    '-nwr',
    'nwr-',
    'n--r',
    'xn--abc',
    'nw r',
  ]) {
    assert.ok(!isSlugShape(bad), bad);
  }
});

test('reserved names are never available, and the platform labels are reserved', () => {
  for (const name of ['www', 'live', 'api', 'admin', 'mail', 'staging', 'reports', 'photos']) {
    assert.ok(RESERVED_SLUGS.has(name) || name.length < 3, name);
    assert.ok(!isAvailableShape(name), name);
  }
  assert.ok(isAvailableShape('nwr'));
});
