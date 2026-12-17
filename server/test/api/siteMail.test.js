// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditRepo } from '../../src/db/repos/audit.js';
import { mailSendsRepo } from '../../src/db/repos/mailSends.js';
import { usersRepo } from '../../src/db/repos/users.js';
import { withSendLog } from '../../src/mail/sendLog.js';
import { apiClient } from '../helpers/client.js';
import { testDb } from '../helpers/db.js';
import { addClub } from '../helpers/rm.js';
import { startTestServer, tokenFromMail } from '../helpers/server.js';

// The site admin's Mail tab and History filters (L27): SES status, 90 days of sends (kind and
// result only), and the history by club, account, kind of action and date.

const PASSWORD = 'a long test password';

/** @param {{ url: string, sent: any[] }} server @param {string} email */
async function person({ url, sent }, email) {
  const api = apiClient(url);
  await api.post('/auth/signup', { name: email.split('@')[0], email, password: PASSWORD });
  const res = await api.post('/auth/verify', {
    token: tokenFromMail(sent, email, '/verify'),
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  return api;
}

/** @param {import('node:test').TestContext} t @param {any} [options] @param {Record<string, string>} [env] */
async function setup(t, options = {}, env = {}) {
  const server = await startTestServer(t, env, options);
  const { db } = server.running;
  const users = usersRepo(db);
  const boss = await person(server, 'boss@example.com');
  const id = (/** @type {string} */ email) => /** @type {any} */ (users.getByEmail(email)).id;
  users.setSiteAdmin(id('boss@example.com'), true);
  const alex = await person(server, 'alex@example.com');
  return { ...server, db, boss, alex, id };
}

test('the Mail tab shows what went out by kind, with no addresses; others cannot', async (t) => {
  const { url, db, boss, alex } = await setup(t);
  assert.equal((await apiClient(url).get('/admin/mail')).status, 401);
  assert.equal((await alex.get('/admin/mail')).status, 403);
  const res = await boss.get('/admin/mail');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body.transport, 'log');
  assert.equal(res.body.ses, null);
  assert.equal(res.body.keepDays, 90);
  const verify = res.body.byKind.find((/** @type {any} */ k) => k.kind === 'verifyEmail');
  assert.equal(verify.sent, 2);
  assert.equal(verify.failed, 0);
  assert.equal(res.body.byDay.at(-1).sent >= 2, true);
  const stored = JSON.stringify(db.prepare('SELECT * FROM mail_sends').all());
  assert.equal(stored.includes('@'), false, 'no address is kept');
});

test('a failed send is logged with the error’s name only, and sends older than 90 days go', async (t) => {
  let now = Date.UTC(2027, 3, 11);
  const db = testDb(t, { clock: () => now });
  const failing = {
    async send() {
      const err = new Error('Rejected: alex@example.com is not verified');
      err.name = 'MessageRejected';
      throw err;
    },
  };
  const log = /** @type {any} */ ({ warn() {} });
  const mailer = withSendLog(failing, db, log);
  await assert.rejects(
    mailer.send({ to: 'alex@example.com', subject: 's', text: 't', kind: 'resetPassword' }),
  );
  const sends = mailSendsRepo(db);
  assert.deepEqual(sends.byKind(0), [
    { kind: 'resetPassword', sent: 0, failed: 1, lastAt: now, lastError: 'MessageRejected' },
  ]);
  now += 91 * 24 * 60 * 60 * 1000;
  assert.equal(sends.purge(now), 1);
  assert.deepEqual(sends.byKind(0), []);
});

test('SES status: production access and quota, or what to fix when it can’t be read', async (t) => {
  const account = {
    productionAccess: true,
    sendingEnabled: true,
    max24HourSend: 50000,
    sentLast24Hours: 12,
    maxSendRate: 14,
    enforcementStatus: 'HEALTHY',
  };
  let calls = 0;
  const { boss } = await setup(
    t,
    {
      sesAccount: async () => {
        calls += 1;
        return account;
      },
    },
    { RMLIVE_MAIL_TRANSPORT: 'ses' },
  );
  const [res] = await Promise.all([boss.get('/admin/mail'), boss.get('/admin/mail')]);
  assert.equal(res.body.transport, 'ses');
  assert.deepEqual(res.body.ses, { account, error: null });
  // Pages loading together share one request too.
  await Promise.all([boss.get('/admin/mail'), boss.get('/admin/mail')]);
  assert.equal(calls, 1, 'SES is asked at most once a minute');
});

test('SES status says to add ses:GetAccount when the policy lacks it', async (t) => {
  const { boss } = await setup(
    t,
    {
      sesAccount: async () => {
        const err = new Error('not allowed');
        err.name = 'AccessDeniedException';
        throw err;
      },
    },
    { RMLIVE_MAIL_TRANSPORT: 'ses' },
  );
  const res = await boss.get('/admin/mail');
  assert.equal(res.body.ses.account, null);
  assert.match(res.body.ses.error, /ses:GetAccount/);
});

test('the history filters by club, account, kind of action and dates', async (t) => {
  const { db, boss, alex, id } = await setup(t);
  const nwr = addClub(db, 'nwr');
  addClub(db, 'other');
  const audit = auditRepo(db);
  const alexId = id('alex@example.com');
  const bossId = id('boss@example.com');
  const at = (/** @type {string} */ day) => Date.parse(`${day}T12:00:00Z`);
  const add = (/** @type {any} */ e, /** @type {string} */ day) => {
    audit.add(e);
    db.prepare(
      'UPDATE audit_log SET created_at = ? WHERE id = (SELECT MAX(id) FROM audit_log)',
    ).run(at(day));
  };
  add(
    { clubId: nwr.club.id, userId: alexId, action: 'club.details_changed', detail: {}, ip: null },
    '2027-04-10',
  );
  add(
    {
      clubId: nwr.club.id,
      userId: bossId,
      action: 'person.removed',
      detail: { userId: alexId, name: 'alex' },
      ip: null,
    },
    '2027-04-11',
  );
  add(
    {
      clubId: null,
      userId: bossId,
      action: 'user.disabled',
      detail: { userId: 9999, name: 'x' },
      ip: null,
    },
    '2027-04-12',
  );

  assert.equal((await alex.get('/admin/audit?club=nwr')).status, 403);
  assert.equal((await boss.get('/admin/audit?group=nonsense')).status, 400);
  assert.equal((await boss.get('/admin/audit?from=2027-13-45')).status, 400);
  assert.equal((await boss.get('/admin/audit?from=yesterday')).status, 400);
  assert.equal((await boss.get('/admin/audit?to=2027-02-31')).status, 400);

  /** @param {string} q */
  const actions = async (q) =>
    (await boss.get(`/admin/audit?${q}`)).body.entries
      .map((/** @type {any} */ e) => e.action)
      .filter((/** @type {string} */ a) => a !== 'user.site_admin');
  assert.deepEqual(await actions('club=nwr'), ['person.removed', 'club.details_changed']);
  assert.deepEqual(await actions('club=nope'), []);
  assert.deepEqual(await actions(`account=${alexId}`), ['person.removed', 'club.details_changed']);
  // A deleted account's own deletion is found by its id too.
  add(
    { clubId: null, userId: bossId, action: 'user.deleted', detail: { id: 4242 }, ip: null },
    '2027-04-13',
  );
  assert.deepEqual(await actions('account=4242'), ['user.deleted']);
  assert.deepEqual(await actions('group=people'), ['person.removed']);
  assert.deepEqual(await actions('group=accounts'), ['user.deleted', 'user.disabled']);
  assert.deepEqual(await actions('from=2027-04-11&to=2027-04-11'), ['person.removed']);
  assert.deepEqual(await actions('club=nwr&from=2027-04-11'), ['person.removed']);
});
