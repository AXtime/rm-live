// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decrypt, encrypt } from '../backups/crypto.js';
import { copyDatabaseTo } from '../db/repos/maintenance.js';

const DAY = 24 * 60 * 60 * 1000;

/** How many daily copies are kept; copies made on the 1st of a month are kept for a year. */
export const KEEP_DAYS = 30;

/** @param {Date} d @returns {string} YYYY-MM-DD in UTC */
const isoDay = (d) => d.toISOString().slice(0, 10);

/**
 * Where the copy made on that day is kept in file storage.
 * @param {string} day YYYY-MM-DD
 */
export const dbBackupKey = (day) => `db/rmlive-${day}.db.gz.rmlb`;

/**
 * The copies to delete after making today's: the one from KEEP_DAYS ago unless it was a 1st of
 * the month, and on a 1st, the 1st of the same month a year ago. Storage can't list files, so
 * this only ever looks back one step; a copy is left behind if the server was down that night.
 * @param {Date} now
 * @returns {string[]} Storage keys.
 */
export function expiredBackups(now) {
  const keys = [];
  const old = new Date(now.getTime() - KEEP_DAYS * DAY);
  if (old.getUTCDate() !== 1) keys.push(dbBackupKey(isoDay(old)));
  if (now.getUTCDate() === 1) {
    const lastYear = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1));
    keys.push(dbBackupKey(isoDay(lastYear)));
  }
  return keys;
}

/**
 * Copy the database to file storage, compressed and encrypted with the backup key, then delete
 * the copies that have aged out.
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage
 * @param {Buffer} deps.key The backup key.
 * @param {string} deps.dataDir A scratch copy is written here first.
 * @param {() => number} [deps.clock]
 * @returns {Promise<{ key: string, bytes: number }>}
 */
export async function backupDatabase({ db, storage, key, dataDir, clock = Date.now }) {
  const now = new Date(clock());
  const scratch = path.join(dataDir, `db-copy-${randomBytes(6).toString('hex')}.tmp`);
  try {
    copyDatabaseTo(db, scratch);
    const file = encrypt(key, gzipSync(await readFile(scratch)));
    const storageKey = dbBackupKey(isoDay(now));
    await storage.put(storageKey, file, { contentType: 'application/octet-stream' });
    for (const old of expiredBackups(now)) await storage.remove(old);
    return { key: storageKey, bytes: file.length };
  } finally {
    await rm(scratch, { force: true });
  }
}

/**
 * The database file kept for `day`, decrypted and decompressed, or null when there is none.
 * @param {{ storage: import('../storage/storage.js').Storage, key: Buffer }} deps
 * @param {string} day YYYY-MM-DD
 * @returns {Promise<Buffer | null>}
 */
export async function fetchDatabaseBackup({ storage, key }, day) {
  const file = await storage.get(dbBackupKey(day));
  return file ? gunzipSync(decrypt(key, file)) : null;
}
