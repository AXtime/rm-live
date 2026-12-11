// SPDX-License-Identifier: AGPL-3.0-only

import { createECDH } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generateVAPIDKeys } from 'web-push';

// The VAPID keys that sign web push messages (RFC 8292). Browsers subscribe with the public key,
// and push services accept only messages signed with the matching private key, so a leaked
// subscription is useless without it. Production sets both in the environment
// (RMLIVE_VAPID_PUBLIC_KEY, RMLIVE_VAPID_PRIVATE_KEY; `npm run push:keys` makes a pair). Changing
// them ends every subscription: followers have to tap Follow again.

/** @typedef {{ publicKey: string, privateKey: string }} VapidKeys */

const B64URL = /^[A-Za-z0-9_-]+$/;

/**
 * Throws unless the keys are one P-256 pair in base64url: the public key (65 bytes) must be the
 * private key's (32 bytes), or browsers would subscribe to a key nothing signs with.
 * @param {VapidKeys} keys
 * @param {string} where
 * @returns {VapidKeys}
 */
export function checkVapidKeys(keys, where) {
  const pub = B64URL.test(keys.publicKey) ? Buffer.from(keys.publicKey, 'base64url') : null;
  const priv = B64URL.test(keys.privateKey) ? Buffer.from(keys.privateKey, 'base64url') : null;
  let matches = false;
  if (pub?.length === 65 && pub[0] === 4 && priv?.length === 32) {
    try {
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(priv);
      matches = ecdh.getPublicKey().equals(pub);
    } catch {
      matches = false;
    }
  }
  if (!matches) {
    throw new Error(`${where}: the VAPID keys must be a P-256 key pair in base64url`);
  }
  return keys;
}

/**
 * The keys to send with: from the environment when set; otherwise, with files on local disk
 * (development), a pair kept in `<dataDir>/vapid.json`, made on first run. With a bucket
 * (production) and no keys set, null: notifications are off and the Follow button isn't shown.
 * @param {import('../config.js').Config} config
 * @returns {VapidKeys | null}
 */
export function loadVapidKeys(config) {
  if (config.vapidPublicKey && config.vapidPrivateKey) {
    return checkVapidKeys(
      { publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey },
      'RMLIVE_VAPID_PUBLIC_KEY and RMLIVE_VAPID_PRIVATE_KEY',
    );
  }
  if (config.storage === 's3') return null;
  const file = path.join(config.dataDir, 'vapid.json');
  try {
    // `wx` only creates: a pair already there (or made at the same moment) is kept.
    writeFileSync(file, `${JSON.stringify(generateVAPIDKeys(), null, 2)}\n`, {
      mode: 0o600,
      flag: 'wx',
    });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EEXIST') throw err;
  }
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  return checkVapidKeys(
    { publicKey: String(saved.publicKey ?? ''), privateKey: String(saved.privateKey ?? '') },
    file,
  );
}
