// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearSessionCookie,
  SESSION_TTL_MS,
  sessionCookie,
  sessionStore,
  TOUCH_INTERVAL_MS,
  tokenToId,
} from '../../src/auth/sessions.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { testDb } from '../helpers/db.js';

/** @param {import('node:test').TestContext} t */
function setup(t) {
  let now = 1_000_000;
  const db = testDb(t, { clock: () => now });
  const user = usersRepo(db).insert({ email: 'a@example.com', name: 'A', passwordHash: 'x' });
  return { db, user, store: sessionStore(db), advance: (/** @type {number} */ ms) => (now += ms) };
}

test('only the token hash is stored, and a session loads only on its own host', (t) => {
  const { db, user, store } = setup(t);
  const { token, session } = store.create({ userId: user.id, host: 'nwr.axti.me' });
  assert.equal(session.id, tokenToId(token));
  const stored = db
    .prepare('SELECT id FROM sessions')
    .all()
    .map((r) => r.id);
  assert.deepEqual(stored, [tokenToId(token)]);
  assert.ok(!stored.includes(token));
  assert.equal(store.load(token, 'nwr.axti.me')?.userId, user.id);
  assert.equal(store.load(token, 'other.axti.me'), null);
  assert.equal(store.load('not-a-token', 'nwr.axti.me'), null);
  assert.equal(store.load(null, 'nwr.axti.me'), null);
});

test('sessions slide with use and expire when idle', (t) => {
  const { user, store, advance } = setup(t);
  const { token, session } = store.create({ userId: user.id, host: 'h' });
  advance(TOUCH_INTERVAL_MS);
  const renewed = store.load(token, 'h');
  assert.equal(renewed?.renewed, true);
  assert.ok((renewed?.expiresAt ?? 0) > session.expiresAt);
  advance(SESSION_TTL_MS);
  assert.equal(store.load(token, 'h'), null);
  assert.equal(store.purgeExpired(), 0, 'the expired session was already removed on load');
});

test('cookies are host-only and HttpOnly; Secure over https', () => {
  assert.equal(
    sessionCookie('t', 60_000, false),
    'rml_sid=t; Path=/; HttpOnly; SameSite=Lax; Max-Age=60',
  );
  assert.equal(
    sessionCookie('t', 60_000, true),
    '__Host-rml_sid=t; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=60',
  );
  assert.doesNotMatch(sessionCookie('t', 1, true), /Domain/);
  assert.match(clearSessionCookie(true), /^__Host-rml_sid=; .*Max-Age=0$/);
});
