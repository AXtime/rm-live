// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { generateVAPIDKeys } from 'web-push';
import { checkVapidKeys, loadVapidKeys } from '../../src/push/vapid.js';
import { createWebPushSender, isPushServiceEndpoint } from '../../src/push/webPush.js';
import { memoryLogger } from '../helpers/log.js';
import { tempDir } from '../helpers/tmp.js';

test('only the browsers’ own push services are accepted', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://web.push.apple.com/QAbc',
    'https://wns2-by3p.notify.windows.com/w/?token=abc',
  ]) {
    assert.ok(isPushServiceEndpoint(ok), ok);
  }
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://user:pw@fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com.evil.test/x',
    'https://evilpush.apple.com.test/x',
    'https://127.0.0.1/x',
    'https://localhost/x',
    'not a url',
  ]) {
    assert.ok(!isPushServiceEndpoint(bad), bad);
  }
});

test('VAPID keys must be a P-256 pair in base64url', () => {
  const keys = generateVAPIDKeys();
  assert.deepEqual(checkVapidKeys(keys, 'test'), keys);
  assert.throws(() => checkVapidKeys({ ...keys, publicKey: 'abc' }, 'test'), /P-256/);
  // Two halves of different pairs.
  const other = generateVAPIDKeys();
  assert.throws(() => checkVapidKeys({ ...keys, privateKey: other.privateKey }, 'test'), /P-256/);
  assert.throws(
    () => checkVapidKeys({ ...keys, privateKey: `${keys.privateKey}!` }, 'test'),
    /P-256/,
  );
});

/** A browser's subscription keys. */
function subscriptionKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
}

test('a message goes to the endpoint signed and encrypted; 404 and 410 mean gone', async () => {
  const keys = generateVAPIDKeys();
  /** @type {{ url: string, init: RequestInit }[]} */
  const calls = [];
  let status = 201;
  const sender = createWebPushSender({
    keys,
    subject: 'mailto:test@axti.test',
    log: memoryLogger(),
    fetch: /** @type {typeof fetch} */ (
      async (url, init) => {
        calls.push({ url: String(url), init: /** @type {RequestInit} */ (init) });
        return new Response(null, { status });
      }
    ),
  });
  assert.equal(sender.publicKey, keys.publicKey);
  const target = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...subscriptionKeys() };
  const payload = { title: '#42 SS', body: 'Run 1: 45.000' };

  assert.equal(await sender.send(target, payload, 'r1x7'), 'sent');
  const { url, init } = calls[0];
  assert.equal(url, target.endpoint);
  assert.equal(init.method, 'POST');
  const headers = /** @type {Record<string, string>} */ (init.headers);
  assert.match(headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.equal(headers['Content-Encoding'], 'aes128gcm');
  assert.equal(headers.TTL, '900');
  assert.equal(headers.Urgency, 'high');
  assert.equal(headers.Topic, 'r1x7');
  assert.ok(!Object.keys(headers).some((h) => h.toLowerCase() === 'content-length'));
  // Encrypted: the payload's text isn't in the body.
  const body = Buffer.from(/** @type {Buffer} */ (init.body));
  assert.ok(body.length > JSON.stringify(payload).length);
  assert.ok(!body.includes('Run 1'));

  status = 410;
  assert.equal(await sender.send(target, payload), 'gone');
  status = 404;
  assert.equal(await sender.send(target, payload), 'gone');
  status = 429;
  assert.equal(await sender.send(target, payload), 'failed');
  // An endpoint that isn't a push service is never contacted.
  const before = calls.length;
  assert.equal(await sender.send({ ...target, endpoint: 'https://127.0.0.1/x' }, payload), 'gone');
  assert.equal(calls.length, before);
});

test('an unreachable push service is a failure, not a crash', async () => {
  const sender = createWebPushSender({
    keys: generateVAPIDKeys(),
    subject: 'mailto:test@axti.test',
    log: memoryLogger(),
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });
  const target = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...subscriptionKeys() };
  assert.equal(await sender.send(target, { title: 'x' }), 'failed');
});

test('VAPID keys: the environment’s, else a pair kept in the data folder, else off with a bucket', (t) => {
  const dataDir = tempDir(t);
  const base = /** @type {import('../../src/config.js').Config} */ (
    /** @type {unknown} */ ({ dataDir, storage: 'disk', vapidPublicKey: '', vapidPrivateKey: '' })
  );
  const made = loadVapidKeys(base);
  assert.ok(made);
  assert.ok(existsSync(path.join(dataDir, 'vapid.json')));
  assert.deepEqual(loadVapidKeys(base), made, 'the same pair on the next start');

  const set = generateVAPIDKeys();
  assert.deepEqual(
    loadVapidKeys({ ...base, vapidPublicKey: set.publicKey, vapidPrivateKey: set.privateKey }),
    set,
  );
  assert.throws(
    () => loadVapidKeys({ ...base, vapidPublicKey: set.publicKey, vapidPrivateKey: 'nope' }),
    /P-256/,
  );
  assert.equal(loadVapidKeys({ ...base, storage: 's3' }), null);
});
