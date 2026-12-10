// SPDX-License-Identifier: AGPL-3.0-only
import { hkdfSync } from 'node:crypto';
import { decrypt, encrypt } from '../backups/crypto.js';

/**
 * Seals RM 3 club keys so live can hand a club's key to its next computer (L12). The sealing key
 * is derived from the backup key (RMLIVE_BACKUP_KEY) for this one purpose, so neither key opens
 * the other's data. AES-256-GCM, as backups.
 * @typedef {{ seal: (key: string) => Buffer, open: (sealed: Buffer) => string }} KeySealer
 * @param {Buffer} backupKey
 * @returns {KeySealer}
 */
export function createKeySealer(backupKey) {
  const key = Buffer.from(
    hkdfSync('sha256', backupKey, Buffer.alloc(0), 'rmlive club key seal', 32),
  );
  return {
    seal: (clubKey) => encrypt(key, Buffer.from(clubKey, 'utf8')),
    open: (sealed) => decrypt(key, sealed).toString('utf8'),
  };
}
