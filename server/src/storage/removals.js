// SPDX-License-Identifier: AGPL-3.0-only
import { fileRemovalsRepo } from '../db/repos/fileRemovals.js';

/** Keys of public photo files (L18): they live in the photo storage, not with the rest. */
export const PHOTO_KEY = /^p\//;

/**
 * Files being uploaded right now. An upload queues its file for removal before it writes it, so a
 * crash leaves nothing behind, and takes it off the queue once recorded; meanwhile a run of
 * removePendingFiles (nightly) must not remove it from under the upload.
 */
const uploading = new Set();

/**
 * Run an upload of `key`, queued for removal before it starts (see `uploading`).
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function whileUploading(key, fn) {
  uploading.add(key);
  try {
    return await fn();
  } finally {
    uploading.delete(key);
  }
}

/**
 * Remove the files waiting for it (L9). One that storage won't remove stays queued for the next
 * try (after the next deletion, and every night). Photo files (`p/…`) go to the photo storage;
 * without one they wait.
 * @param {{ db: import('../db/sqlite.js').Db, storage?: import('./storage.js').Storage, photoFiles?: import('./storage.js').Storage | null, log: import('../log.js').Logger }} deps
 * @returns {Promise<{ removed: number, failed: number }>}
 */
export async function removePendingFiles({ db, storage, photoFiles = null, log }) {
  if (!storage && !photoFiles) return { removed: 0, failed: 0 };
  const removals = fileRemovalsRepo(db);
  let removed = 0;
  let failed = 0;
  for (const key of removals.pending(1000, {
    photos: Boolean(photoFiles),
    others: Boolean(storage),
  })) {
    if (uploading.has(key)) continue;
    const where = /** @type {import('./storage.js').Storage} */ (
      PHOTO_KEY.test(key) ? photoFiles : storage
    );
    try {
      await where.remove(key);
      removals.done(key);
      removed += 1;
    } catch (err) {
      failed += 1;
      log.warn('File not removed; will try again', { err, key });
    }
  }
  // Files whose storage isn't set up here wait, and count as not removed so the night's report
  // says so.
  if (!photoFiles) failed += removals.count(true);
  if (!storage) failed += removals.count(false);
  return { removed, failed };
}
