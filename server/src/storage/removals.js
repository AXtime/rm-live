// SPDX-License-Identifier: AGPL-3.0-only
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';

/**
 * Remove the files waiting for it (L9). One that storage won't remove stays queued for the next
 * try (after the next deletion, and every night).
 * @param {{ db: import('../db/sqlite.js').Db, storage?: import('./storage.js').Storage, log: import('../log.js').Logger }} deps
 * @returns {Promise<{ removed: number, failed: number }>}
 */
export async function removePendingFiles({ db, storage, log }) {
  if (!storage) return { removed: 0, failed: 0 };
  const removals = fileRemovalsRepo(db);
  let removed = 0;
  let failed = 0;
  for (const key of removals.pending(1000)) {
    try {
      await storage.remove(key);
      removals.done(key);
      removed += 1;
    } catch (err) {
      failed += 1;
      log.warn('File not removed; will try again', { err, key });
    }
  }
  return { removed, failed };
}
