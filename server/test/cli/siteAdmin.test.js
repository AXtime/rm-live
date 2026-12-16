// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { run } from '../../src/cli/db.js';
import { auditRepo } from '../../src/db/repos/audit.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { apiClient } from '../helpers/client.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// The first site admin (L17): `npm run db -- site-admin <email>`, run on the server.

const PASSWORD = 'a long test password';

async function setup(/** @type {import('node:test').TestContext} */ t) {
  const server = await startTestServer(t);
  const { db, config } = server.running;
  /** @type {string[]} */
  const lines = [];
  const cli = (/** @type {string[]} */ args) =>
    run(args, {
      env: { RMLIVE_DATA_DIR: config.dataDir, RMLIVE_BASE_DOMAIN: 'axti.test' },
      cwd: config.dataDir,
      out: (s) => lines.push(s),
    });
  const linkIn = () => {
    const line = lines.find((l) => l.includes('/reset-password?token='));
    assert.ok(line, 'a set-password link was printed');
    return line.trim();
  };
  return { ...server, db, config, lines, cli, linkIn, users: usersRepo(db) };
}

test('an address with no account gets a one-time link that makes a working site admin', async (t) => {
  const { url, config, db, users, lines, cli, linkIn } = await setup(t);
  assert.equal(await cli(['site-admin', ' First@Example.com ', '--name', 'Chris']), 0);
  const link = linkIn();
  assert.match(link, /^http:\/\/live\.axti\.test\/reset-password\?token=[\w-]+$/);
  const made = /** @type {any} */ (users.getByEmail('first@example.com'));
  assert.equal(made.name, 'Chris');
  assert.equal(made.isSiteAdmin, false, 'not until the link is used');
  assert.equal(made.emailVerifiedAt, null);

  // Nothing about the link is kept in the history or the log.
  const token = new URL(link).searchParams.get('token') ?? '';
  const entry = auditRepo(db).listAll()[0];
  assert.equal(entry.action, 'user.site_admin_link');
  assert.equal(entry.detail.by, 'command line');
  assert.equal(JSON.stringify(entry).includes(token), false);
  const logFile = path.join(config.dataDir, 'logs', 'rmlive.log');
  assert.equal(readFileSync(logFile, 'utf8').includes(token), false);

  // Before the password is set, nobody can log in.
  const api = apiClient(url);
  assert.notEqual(
    (await api.post('/auth/login', { email: 'first@example.com', password: '!not-set' })).status,
    200,
  );
  // A password reset asked for on the site doesn't spoil the link.
  assert.equal(
    (await apiClient(url).post('/auth/password-reset', { email: 'first@example.com' })).status,
    202,
  );
  const set = await api.post('/auth/password-reset/confirm', { token, password: PASSWORD });
  assert.equal(set.status, 200);
  assert.equal((await api.get('/admin/clubs')).status, 200, 'a site admin now');
  assert.notEqual(users.getByEmail('first@example.com')?.emailVerifiedAt, null);
  const granted = auditRepo(db).listAll()[0];
  assert.equal(granted.action, 'user.site_admin');
  assert.equal(granted.detail.by, 'set-password link');
  assert.equal(
    (await apiClient(url).post('/auth/password-reset/confirm', { token, password: PASSWORD }))
      .status,
    400,
    'the link works once',
  );

  // Running it again for a confirmed account prints no link.
  lines.length = 0;
  assert.equal(await cli(['site-admin', 'first@example.com']), 0);
  assert.deepEqual(lines, ['first@example.com is a site admin']);
});

test('an account that never confirmed its email gets a link too', async (t) => {
  const { url, sent, users, cli, linkIn } = await setup(t);
  await apiClient(url).post('/auth/signup', {
    name: 'Sam',
    email: 'sam@example.com',
    password: PASSWORD,
  });
  assert.ok(tokenFromMail(sent, 'sam@example.com', '/verify'));
  assert.equal(await cli(['site-admin', 'sam@example.com']), 0);
  linkIn();
  assert.equal(users.getByEmail('sam@example.com')?.name, 'Sam', 'the account is kept');
  assert.equal(users.getByEmail('sam@example.com')?.isSiteAdmin, false);

  // Sam confirms the address first: the printed link can't set another password.
  const token = new URL(linkIn()).searchParams.get('token') ?? '';
  const sam = apiClient(url);
  const verified = await sam.post('/auth/verify', {
    token: tokenFromMail(sent, 'sam@example.com', '/verify'),
    password: PASSWORD,
  });
  assert.equal(verified.status, 200);
  const late = await apiClient(url).post('/auth/password-reset/confirm', {
    token,
    password: 'another long password',
  });
  assert.equal(late.status, 400);
  assert.equal(users.getByEmail('sam@example.com')?.isSiteAdmin, false);
});

test('an unused or expired link leaves no site admin behind', async (t) => {
  const { url, db, users, lines, cli, linkIn } = await setup(t);
  await cli(['site-admin', 'typo@example.com']);
  const token = new URL(linkIn()).searchParams.get('token') ?? '';
  const typo = /** @type {any} */ (users.getByEmail('typo@example.com'));

  // Whoever has the mailbox and uses Forgot password gets a password, not site admin.
  const api = apiClient(url);
  await api.post('/auth/password-reset', { email: 'typo@example.com' });
  assert.equal(users.getById(typo.id)?.isSiteAdmin, false);

  // --remove makes the link useless.
  lines.length = 0;
  assert.equal(await cli(['site-admin', 'typo@example.com', '--remove']), 0);
  assert.match(lines.at(-1) ?? '', /no longer works/);
  const used = await api.post('/auth/password-reset/confirm', { token, password: PASSWORD });
  assert.equal(used.status, 400);
  assert.equal(users.getById(typo.id)?.isSiteAdmin, false);

  // An expired link doesn't work either.
  lines.length = 0;
  await cli(['site-admin', 'typo@example.com']);
  const late = new URL(linkIn()).searchParams.get('token') ?? '';
  db.prepare('UPDATE site_admin_links SET expires_at = 1').run();
  const res = await api.post('/auth/password-reset/confirm', { token: late, password: PASSWORD });
  assert.equal(res.status, 400);
  assert.equal(users.getById(typo.id)?.isSiteAdmin, false);
});

test('an old-site account not taken back, or a disabled one, is refused', async (t) => {
  const { db, users, lines, cli } = await setup(t);
  const old = users.insert({ email: 'old@example.com', name: 'Old', passwordHash: '!old-site' });
  db.prepare('UPDATE users SET legacy_id = ? WHERE id = ?').run('abc', old.id);
  assert.equal(await cli(['site-admin', 'old@example.com']), 1);
  assert.match(lines.at(-1) ?? '', /Forgot password/);
  assert.equal(users.getById(old.id)?.isSiteAdmin, false);
  assert.equal(lines.join('\n').includes('token='), false);

  // Once taken back (the reset link confirms the address), it works.
  users.markEmailVerified(old.id);
  assert.equal(await cli(['site-admin', 'old@example.com']), 0);
  assert.equal(users.getById(old.id)?.isSiteAdmin, true);

  const off = users.insert({
    email: 'off@example.com',
    name: 'Off',
    passwordHash: 'x',
    emailVerifiedAt: 1,
  });
  users.setDisabled(off.id, true);
  assert.equal(await cli(['site-admin', 'off@example.com']), 1);
  assert.equal(users.getById(off.id)?.isSiteAdmin, false);
});

test('site-admins lists them and --remove takes the flag off', async (t) => {
  const { db, users, lines, cli } = await setup(t);
  assert.equal(await cli(['site-admins']), 0);
  assert.match(lines.at(-1) ?? '', /No site admins/);

  const boss = users.insert({
    email: 'boss@example.com',
    name: 'Boss',
    passwordHash: 'x',
    emailVerifiedAt: 1,
    isSiteAdmin: true,
  });
  await cli(['site-admin', 'new@example.com']);
  lines.length = 0;
  assert.equal(await cli(['site-admins']), 0);
  assert.equal(lines[0], 'boss@example.com  Boss');
  assert.match(
    lines[1],
    /^new@example\.com {2}new {2}\(waiting for its set-password link, until .+ UTC\)$/,
  );
  assert.equal(lines.length, 2);

  assert.equal(await cli(['site-admin', 'nobody@example.com', '--remove']), 1);
  assert.equal(await cli(['site-admin', 'boss@example.com', '--remove']), 0);
  assert.equal(users.getById(boss.id)?.isSiteAdmin, false);
  assert.match(lines.at(-1) ?? '', /no verified, enabled site admin/);
  const entry = auditRepo(db).listAll()[0];
  assert.equal(entry.action, 'user.not_site_admin');
  assert.equal(entry.detail.by, 'command line');
});

test('bad arguments print the usage', async (t) => {
  const { users, cli } = await setup(t);
  assert.equal(await cli(['site-admin']), 2);
  assert.equal(await cli(['site-admin', 'not-an-email']), 2);
  assert.equal(await cli(['site-admin', 'a@example.com', '--name']), 2);
  assert.equal(await cli(['site-admin', 'a@example.com', '--nope']), 2);
  assert.equal(await cli(['site-admin', 'a@example.com', 'b@example.com']), 2);
  assert.equal(await cli(['site-admins', 'x']), 2);
  assert.equal(users.getByEmail('a@example.com'), null);
});
