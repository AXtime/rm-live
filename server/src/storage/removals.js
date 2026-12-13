// SPDX-License-Identifier: AGPL-3.0-only
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';

/** Keys of public photo files (L18): they live in the photo storage, not with the rest. */
export const PHOTO_KEY = /^p\//;

/**
 * Remove the files waiting for it (L9). One that storage won't remove stays queued for the next
 * try (after the next deletion, and every night). Photo files (`p/…`) go to the photo storage;
 * without one they wait.
 * @param {{ db: import('../db/sqlite.js').Db, storage?: import('./storage.js').Storage, photoFiles?: import('./storage.js').Storage | null, log: import('../log.js').Logger }} deps
 * @returns {Promise<{ removed: number, failed: number }>}
 */
export async function removePendingFiles({ db, storage, photoFiles = null, log }) {
  if (!storage) return { removed: 0, failed: 0 };
  const removals = fileRemovalsRepo(db);
  let removed = 0;
  let failed = 0;
  for (const key of removals.pending(1000)) {
    const where = PHOTO_KEY.test(key) ? photoFiles : storage;
    if (!where) continue;
    try {
      await where.remove(key);
      removals.done(key);
      removed += 1;
    } catch (err) {
      failed += 1;
      log.warn('File not removed; will try again', { err, key });
    }
  }
  return { removed, failed };
}
