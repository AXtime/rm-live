// SPDX-License-Identifier: AGPL-3.0-only
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Backups are encrypted at rest (AGENTS.md rule 9) with AES-256-GCM under one server key. Each
// file is `RMLB1` + a fresh 12-byte nonce + the 16-byte tag + the ciphertext, so a file can't be
// read or changed without the key, and a damaged file fails to open instead of restoring junk.

const MAGIC = Buffer.from('RMLB1');
const NONCE = 12;
const TAG = 16;

/**
 * The backup key: `backupKey` (RMLIVE_BACKUP_KEY, 32 bytes in base64) when set. Otherwise, only
 * for disk storage, `<dataDir>/backup.key`, made on first use and readable only by the server's
 * user. With S3 storage the key must be set, so losing the server's disk never loses the key.
 * @param {Pick<import('../config.js').Config, 'backupKey' | 'storage' | 'dataDir'>} config
 * @returns {Buffer}
 */
export function loadBackupKey(config) {
  if (config.backupKey) return parseKey(config.backupKey, 'RMLIVE_BACKUP_KEY');
  if (config.storage === 's3') {
    throw new Error('storage is s3, so backupKey (RMLIVE_BACKUP_KEY) must be set');
  }
  const file = path.join(config.dataDir, 'backup.key');
  // `wx` makes the key only if there's none, in one step, so two servers starting at once can't
  // each write their own.
  try {
    writeFileSync(file, `${randomBytes(32).toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if (/** @type {any} */ (err)?.code !== 'EEXIST') throw err;
  }
  return parseKey(readFileSync(file, 'utf8').trim(), file);
}

/** @param {string} text @param {string} where */
function parseKey(text, where) {
  const key = Buffer.from(text, 'base64');
  if (key.length !== 32) throw new Error(`${where} must be 32 bytes in base64`);
  return key;
}

/**
 * @param {Buffer} key
 * @param {Buffer} data
 * @returns {Buffer}
 */
export function encrypt(key, data) {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), body]);
}

/**
 * Throws when the file isn't one of ours, or was changed or damaged.
 * @param {Buffer} key
 * @param {Buffer} file
 * @returns {Buffer}
 */
export function decrypt(key, file) {
  if (file.length < MAGIC.length + NONCE + TAG || !file.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Not an encrypted backup');
  }
  const start = MAGIC.length;
  const nonce = file.subarray(start, start + NONCE);
  const tag = file.subarray(start + NONCE, start + NONCE + TAG);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(file.subarray(start + NONCE + TAG)), decipher.final()]);
}
