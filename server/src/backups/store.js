// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from '../api/errors.js';
import { backupsRepo } from '../db/repos/backups.js';
import { decrypt, encrypt } from './crypto.js';

// Cloud backups (L6): stored encrypted through the file storage interface, indexed in the
// `backups` table. Used by RM 3's /api/v1/backups, RM 2.3's /api/backup and the club page.

/**
 * RM 2.3's backup file names, `axtime-backup_<label>_YYYY-MM-DD-HH-MM-SS.zip`. RM puts the name
 * in the download address as it is, and reads the date back from after the last `_`, so the
 * label may not hold anything that would break either.
 */
export const RM2_BACKUP_NAME =
  /^axtime-backup_([^/\\?#%&\s\p{Cc}]{0,120})_(\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2})\.zip$/u;

/**
 * The protocol's limit for one RM 3 backup. Kept under Cloudflare's 100 MB request body limit
 * (Free and Pro plans), so a backup that's too big gets this server's own error instead of
 * Cloudflare's bare 413. Real backups are far smaller: they leave photo files out.
 */
export const MAX_BACKUP_BYTES = 95 * 1024 * 1024;

/** Default limits for one club. */
export const CLUB_LIMITS = { count: 500, bytes: 10 * 1024 * 1024 * 1024 };

/**
 * At most `n` callers at once; the rest wait their turn, before reading anything. Uploads are
 * held in memory while they are read and encrypted, so this bounds the memory a burst can take.
 * @param {number} n
 */
export function createGate(n) {
  let running = 0;
  /** @type {(() => void)[]} */
  const waiting = [];
  return {
    /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
    async run(fn) {
      // A turn that ends hands its place straight to the next in line, so `running` never
      // drops while someone waits.
      if (running >= n) await new Promise((resolve) => waiting.push(() => resolve(undefined)));
      else running++;
      try {
        return await fn();
      } finally {
        const next = waiting.shift();
        if (next) next();
        else running--;
      }
    },
    /** Whether anyone holds or waits for a turn. */
    busy() {
      return running > 0 || waiting.length > 0;
    },
  };
}

/**
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../storage/storage.js').Storage} deps.storage
 * @param {Buffer} deps.key From `loadBackupKey`.
 * @param {{ count: number, bytes: number }} [deps.limits] Per club.
 * @param {import('../log.js').Logger} [deps.log]
 */
export function createBackupStore({ db, storage, key, limits = CLUB_LIMITS, log }) {
  const backups = backupsRepo(db);
  const gate = createGate(2);

  return {
    /**
     * Run an upload (reading its body and saving it) holding one of the two upload permits, so a
     * burst of uploads never holds more than two files in memory.
     * @template T
     * @param {() => Promise<T>} fn
     * @returns {Promise<T>}
     */
    upload(fn) {
      return gate.run(fn);
    },

    /**
     * Store a backup. Call it inside `upload()` when the data comes from a request. A backup with the same file name in the same club is replaced.
     * Throws 409 when the club would go over its limits.
     * @param {{ clubId: number, format: 'axtbak' | 'rm2', label: string, fileName: string, data: Buffer }} b
     * @returns {Promise<import('../db/repos/backups.js').Backup>}
     */
    save(b) {
      return (async () => {
        const storageKey = `backups/${b.clubId}/${randomBytes(12).toString('base64url')}.bin`;
        const sha256 = createHash('sha256').update(b.data).digest('hex');
        await storage.put(storageKey, encrypt(key, b.data), {
          contentType: 'application/octet-stream',
        });
        let saved;
        let replaced;
        try {
          ({ saved, replaced } = db.transaction(() => {
            const before = backups.byFileName(b.clubId, b.fileName);
            const use = backups.usage(b.clubId);
            const count = use.count + (before ? 0 : 1);
            const bytes = use.bytes - (before?.size ?? 0) + b.data.length;
            if (count > limits.count || bytes > limits.bytes) {
              throw new HttpError(
                'conflict',
                `This club has reached its cloud backup limit (${limits.count} backups or ${Math.round(limits.bytes / 1024 ** 3)} GB). Delete old backups first.`,
              );
            }
            if (before) backups.remove(b.clubId, before.id);
            const row = backups.insert({
              id: randomBytes(9).toString('base64url'),
              clubId: b.clubId,
              format: b.format,
              label: b.label,
              fileName: b.fileName,
              size: b.data.length,
              sha256,
              storageKey,
            });
            return { saved: row, replaced: before?.storageKey };
          }));
        } catch (err) {
          await storage.remove(storageKey).catch(() => {});
          throw err;
        }
        if (replaced) {
          await storage.remove(replaced).catch((/** @type {unknown} */ e) => {
            log?.warn('Could not remove a replaced backup file', {
              key: replaced,
              error: String(e),
            });
          });
        }
        return saved;
      })();
    },

    /**
     * The backup's bytes as RM sent them. Throws when the file is missing or damaged.
     * @param {import('../db/repos/backups.js').Backup} backup
     * @returns {Promise<Buffer>}
     */
    async open(backup) {
      const file = await storage.get(backup.storageKey);
      if (!file) throw new HttpError('internal', 'The backup file is missing');
      const data = decrypt(key, file);
      if (createHash('sha256').update(data).digest('hex') !== backup.sha256) {
        throw new HttpError('internal', 'The backup file is damaged');
      }
      return data;
    },

    /**
     * Delete a backup: the file first, so a storage failure leaves the row for a retry.
     * @param {import('../db/repos/backups.js').Backup} backup
     */
    async remove(backup) {
      await storage.remove(backup.storageKey);
      backups.remove(backup.clubId, backup.id);
    },
  };
}

/** @typedef {ReturnType<typeof createBackupStore>} BackupStore */

/**
 * A backup as RM 3 sees it: exactly the fields of conversion/sync-protocol.md.
 * @param {import('../db/repos/backups.js').Backup} b
 */
export const backupItem = (b) => ({
  id: b.id,
  label: b.label,
  format: b.format,
  createdAt: b.createdAt,
  size: b.size,
  sha256: b.sha256,
});
