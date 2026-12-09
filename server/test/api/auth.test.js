// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiClient } from '../helpers/client.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

const PASSWORD = 'a long test password';
const EMAIL = 'pat@example.com';

/**
 * Sign up and follow the verification link: returns a logged-in client.
 * @param {string} url
 * @param {import('../../src/mail/mailer.js').Mail[]} sent
 * @param {string} [email]
 */
async function verifiedUser(url, sent, email = EMAIL) {
  const api = apiClient(url);
  assert.equal(
    (await api.post('/auth/signup', { name: 'Pat', email, password: PASSWORD })).status,
    202,
  );
  const res = await api.post('/auth/verify', {
    token: tokenFromMail(sent, email, '/verify'),
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  return api;
}

test('sign up sends a verification link; following it verifies and logs in', async (t) => {
  const { url, sent } = await startTestServer(t);
  const api = apiClient(url);
  const signup = await api.post('/auth/signup', {
    name: ' Pat ',
    email: ' Pat@Example.com ',
    password: PASSWORD,
  });
  assert.equal(signup.status, 202);
  assert.deepEqual(signup.body, { ok: true });
  assert.equal(api.cookie, null, 'sign-up alone does not log in');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, EMAIL);
  assert.match(sent[0].text, /http:\/\/live\.axti\.test\/verify\?token=/);

  const verify = await api.post('/auth/verify', {
    token: tokenFromMail(sent, EMAIL, '/verify'),
    password: PASSWORD,
  });
  assert.equal(verify.status, 200);
  assert.deepEqual(verify.body, {
    user: { id: 1, email: EMAIL, name: 'Pat', emailVerified: true, isSiteAdmin: false },
  });
  assert.match(
    String(verify.headers['set-cookie']),
    /^rml_sid=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/,
  );
  assert.equal((await api.get('/auth/me')).body.user.email, EMAIL);

  // The link works once.
  const again = await apiClient(url).post('/auth/verify', {
    token: tokenFromMail(sent, EMAIL, '/verify'),
    password: PASSWORD,
  });
  assert.equal(again.status, 400);
});

test('sign-up never reveals whether an address has an account', async (t) => {
  const { url, sent } = await startTestServer(t);
  await verifiedUser(url, sent);
  const before = sent.length;
  const res = await apiClient(url).post('/auth/signup', {
    name: 'Someone',
    email: EMAIL,
    password: 'another long password',
  });
  assert.equal(res.status, 202);
  assert.deepEqual(res.body, { ok: true });
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1)?.subject ?? '', /already have an RM Live account/);
  // The existing account keeps its name and password.
  const login = await apiClient(url).post('/auth/login', { email: EMAIL, password: PASSWORD });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.name, 'Pat');
});

test('invalid sign-up and login bodies get 400 with field messages', async (t) => {
  const { url } = await startTestServer(t);
  const api = apiClient(url);
  const signup = await api.post('/auth/signup', {
    name: '',
    email: 'not-an-email',
    password: 'short',
  });
  assert.equal(signup.status, 400);
  assert.deepEqual(Object.keys(signup.body.error.fields).sort(), ['email', 'name', 'password']);
  const login = await api.post('/auth/login', { email: EMAIL });
  assert.equal(login.status, 400);
  assert.ok(login.body.error.fields.password);
  const verify = await api.post('/auth/verify', { token: 'abc' });
  assert.equal(verify.status, 400);
  assert.deepEqual(Object.keys(verify.body.error.fields).sort(), ['password', 'token']);
});

test('login: wrong password and unknown email get the same 401; logout ends the session', async (t) => {
  const { url, sent } = await startTestServer(t);
  await verifiedUser(url, sent);
  for (const body of [
    { email: EMAIL, password: 'wrong password!' },
    { email: 'nobody@example.com', password: PASSWORD },
  ]) {
    const res = await apiClient(url).post('/auth/login', body);
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, {
      error: { code: 'unauthorized', message: 'Wrong email or password' },
    });
  }
  const api = apiClient(url);
  assert.equal(
    (await api.post('/auth/login', { email: 'PAT@example.com', password: PASSWORD })).status,
    200,
  );
  const logout = await api.post('/auth/logout');
  assert.equal(logout.status, 204);
  assert.match(String(logout.headers['set-cookie']), /Max-Age=0/);
  assert.deepEqual((await api.get('/auth/me')).body, { user: null });
});

test('an unverified account can log in and ask for the link again', async (t) => {
  const { url, sent } = await startTestServer(t);
  const api = apiClient(url);
  await api.post('/auth/signup', { name: 'Pat', email: EMAIL, password: PASSWORD });
  const first = tokenFromMail(sent, EMAIL, '/verify');
  const login = await api.post('/auth/login', { email: EMAIL, password: PASSWORD });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.emailVerified, false);
  assert.equal((await api.post('/auth/verify/resend')).status, 202);
  const second = tokenFromMail(sent, EMAIL, '/verify');
  assert.notEqual(second, first);
  // A new link replaces the old one.
  assert.equal(
    (await apiClient(url).post('/auth/verify', { token: first, password: PASSWORD })).status,
    400,
  );
  assert.equal(
    (await apiClient(url).post('/auth/verify', { token: second, password: PASSWORD })).status,
    200,
  );
  assert.equal((await apiClient(url).post('/auth/verify/resend')).status, 401);
});

test('repeated failed logins are locked out with 429 and Retry-After', async (t) => {
  const { url, sent } = await startTestServer(t);
  await verifiedUser(url, sent);
  const api = apiClient(url);
  for (let i = 0; i < 5; i++) {
    assert.equal(
      (await api.post('/auth/login', { email: EMAIL, password: 'wrong password!' })).status,
      401,
    );
  }
  const locked = await api.post('/auth/login', { email: EMAIL, password: PASSWORD });
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers['retry-after']) > 0);
});

test('mail-sending actions are rate limited per address', async (t) => {
  const { url } = await startTestServer(t);
  const api = apiClient(url);
  for (let i = 0; i < 5; i++) {
    assert.equal((await api.post('/auth/password-reset', { email: EMAIL })).status, 202);
  }
  const limited = await api.post('/auth/password-reset', { email: EMAIL });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers['retry-after']);
});

test('password reset: same answer for unknown addresses; the link sets a new password and logs out everywhere', async (t) => {
  const { url, sent } = await startTestServer(t);
  const other = await verifiedUser(url, sent);
  const unknown = await apiClient(url).post('/auth/password-reset', {
    email: 'nobody@example.com',
  });
  assert.equal(unknown.status, 202);
  const before = sent.length;
  const res = await apiClient(url).post('/auth/password-reset', { email: EMAIL });
  assert.equal(res.status, 202);
  assert.equal(sent.length, before + 1);
  const token = tokenFromMail(sent, EMAIL, '/reset-password');

  const short = await apiClient(url).post('/auth/password-reset/confirm', {
    token,
    password: 'short',
  });
  assert.equal(short.status, 400);
  const api = apiClient(url);
  const done = await api.post('/auth/password-reset/confirm', {
    token,
    password: 'a brand new password',
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.user.email, EMAIL);
  assert.deepEqual((await other.get('/auth/me')).body, { user: null }, 'old sessions end');
  assert.equal(
    (await apiClient(url).post('/auth/login', { email: EMAIL, password: PASSWORD })).status,
    401,
  );
  assert.equal(
    (await apiClient(url).post('/auth/login', { email: EMAIL, password: 'a brand new password' }))
      .status,
    200,
  );
  const reused = await apiClient(url).post('/auth/password-reset/confirm', {
    token,
    password: 'yet another password',
  });
  assert.equal(reused.status, 400);
});

test('an expired link is refused', async (t) => {
  const { url, sent, running } = await startTestServer(t);
  await apiClient(url).post('/auth/signup', { name: 'Pat', email: EMAIL, password: PASSWORD });
  running.db.prepare('UPDATE email_tokens SET expires_at = 1').run();
  const res = await apiClient(url).post('/auth/verify', {
    token: tokenFromMail(sent, EMAIL, '/verify'),
    password: PASSWORD,
  });
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /expired/);
});

test('change password needs the current one, keeps this session and ends the others', async (t) => {
  const { url, sent } = await startTestServer(t);
  const api = await verifiedUser(url, sent);
  const other = apiClient(url);
  await other.post('/auth/login', { email: EMAIL, password: PASSWORD });

  const unauth = await apiClient(url).post('/auth/password', {
    currentPassword: PASSWORD,
    newPassword: 'x'.repeat(12),
  });
  assert.equal(unauth.status, 401);
  const wrong = await api.post('/auth/password', {
    currentPassword: 'nope',
    newPassword: 'x'.repeat(12),
  });
  assert.equal(wrong.status, 400);
  assert.ok(wrong.body.error.fields.currentPassword);
  const ok = await api.post('/auth/password', {
    currentPassword: PASSWORD,
    newPassword: 'a changed password',
  });
  assert.equal(ok.status, 200);
  assert.equal((await api.get('/auth/me')).body.user.email, EMAIL);
  assert.deepEqual((await other.get('/auth/me')).body, { user: null });
  assert.match(sent.at(-1)?.subject ?? '', /password was changed/);
});

test('PATCH /auth/me changes the name, with validation and login required', async (t) => {
  const { url, sent } = await startTestServer(t);
  const api = await verifiedUser(url, sent);
  assert.equal((await apiClient(url).patch('/auth/me', { name: 'X' })).status, 401);
  assert.equal((await api.patch('/auth/me', { name: '' })).status, 400);
  const res = await api.patch('/auth/me', { name: 'Pat Driver' });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.name, 'Pat Driver');
});

test('a session only works on the host it was created on', async (t) => {
  const { url, sent } = await startTestServer(t);
  const api = await verifiedUser(url, sent);
  const club = apiClient(url, { host: 'nwr.axti.test' });
  club.cookie = api.cookie;
  assert.deepEqual((await club.get('/auth/me')).body, { user: null });
  // Logging in on a club's host gives a session for that host only.
  assert.equal((await club.post('/auth/login', { email: EMAIL, password: PASSWORD })).status, 200);
  assert.equal((await club.get('/auth/me')).body.user.email, EMAIL);
  assert.equal((await api.get('/auth/me')).body.user.email, EMAIL);
});

test('cross-site writes are refused by the Origin check', async (t) => {
  const { url } = await startTestServer(t);
  const api = apiClient(url);
  const evil = await api.post(
    '/auth/login',
    { email: EMAIL, password: PASSWORD },
    { origin: 'https://evil.example' },
  );
  assert.equal(evil.status, 403);
  const club = await api.post('/auth/logout', {}, { origin: 'http://nwr.axti.test' });
  assert.equal(club.status, 403, 'another club subdomain is another site');
  const same = await api.post('/auth/logout', {}, { origin: 'http://live.axti.test' });
  assert.equal(same.status, 204);
});

test('over https the cookie is Secure and __Host- prefixed', async (t) => {
  const { url, sent } = await startTestServer(t, { RMLIVE_PUBLIC_SCHEME: 'https' });
  const api = apiClient(url);
  await api.post('/auth/signup', { name: 'Pat', email: EMAIL, password: PASSWORD });
  assert.match(sent[0].text, /https:\/\/live\.axti\.test\/verify/);
  const res = await api.post('/auth/verify', {
    token: tokenFromMail(sent, EMAIL, '/verify'),
    password: PASSWORD,
  });
  assert.match(
    String(res.headers['set-cookie']),
    /^__Host-rml_sid=.+; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=\d+$/,
  );
  assert.equal((await api.get('/auth/me')).body.user.email, EMAIL);
});

test('a disabled account is logged out and cannot log in', async (t) => {
  const { url, sent, running } = await startTestServer(t);
  const api = await verifiedUser(url, sent);
  running.db.prepare('UPDATE users SET disabled = 1').run();
  assert.deepEqual((await api.get('/auth/me')).body, { user: null });
  assert.equal(
    (await apiClient(url).post('/auth/login', { email: EMAIL, password: PASSWORD })).status,
    401,
  );
});

test('the verification link needs the account password, and stays usable after a wrong one', async (t) => {
  const { url, sent } = await startTestServer(t);
  await apiClient(url).post('/auth/signup', { name: 'Pat', email: EMAIL, password: PASSWORD });
  const token = tokenFromMail(sent, EMAIL, '/verify');
  const wrong = await apiClient(url).post('/auth/verify', { token, password: 'not the one!' });
  assert.equal(wrong.status, 400);
  assert.ok(wrong.body.error.fields.password);
  assert.equal(
    (await apiClient(url).post('/auth/verify', { token, password: PASSWORD })).status,
    200,
  );
});

test('someone who signs up with another person’s address cannot keep the account', async (t) => {
  const { url, sent } = await startTestServer(t);
  const attacker = apiClient(url);
  const attackerPassword = 'the attacker password';
  await attacker.post('/auth/signup', {
    name: 'Not Pat',
    email: EMAIL,
    password: attackerPassword,
  });
  const attackersLink = tokenFromMail(sent, EMAIL, '/verify');
  assert.equal(
    (await attacker.post('/auth/login', { email: EMAIL, password: attackerPassword })).status,
    200,
  );

  // The owner signs up too: their password isn't taken from the form, they get a link instead.
  const owner = apiClient(url);
  assert.equal(
    (await owner.post('/auth/signup', { name: 'Pat', email: EMAIL, password: PASSWORD })).status,
    202,
  );
  assert.match(sent.at(-1)?.subject ?? '', /Finish setting up/);
  assert.doesNotMatch(sent.at(-1)?.text ?? '', /Not Pat/);
  const finish = await owner.post('/auth/password-reset/confirm', {
    token: tokenFromMail(sent, EMAIL, '/reset-password'),
    password: PASSWORD,
  });
  assert.equal(finish.status, 200);
  assert.equal(finish.body.user.emailVerified, true);

  // The attacker's session, password and verification link are all gone.
  assert.deepEqual((await attacker.get('/auth/me')).body, { user: null });
  assert.equal(
    (await apiClient(url).post('/auth/login', { email: EMAIL, password: attackerPassword })).status,
    401,
  );
  const old = await apiClient(url).post('/auth/verify', {
    token: attackersLink,
    password: attackerPassword,
  });
  assert.equal(old.status, 400);
});

test('changing the password cancels reset links sent before', async (t) => {
  const { url, sent } = await startTestServer(t);
  const api = await verifiedUser(url, sent);
  await apiClient(url).post('/auth/password-reset', { email: EMAIL });
  const token = tokenFromMail(sent, EMAIL, '/reset-password');
  await api.post('/auth/password', {
    currentPassword: PASSWORD,
    newPassword: 'a changed password',
  });
  const res = await apiClient(url).post('/auth/password-reset/confirm', {
    token,
    password: 'the thief password',
  });
  assert.equal(res.status, 400);
});
