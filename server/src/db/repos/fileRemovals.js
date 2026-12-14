// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Files waiting to be removed from file storage (L9).
 * @param {import('../sqlite.js').Db} db
 */
export function fileRemovalsRepo(db) {
  return {
    /** Queue files for removal. Call in the transaction that drops them. @param {string[]} keys */
    add(keys) {
      const insert = db.prepare(
        'INSERT INTO file_removals (storage_key, created_at) VALUES (?, ?) ON CONFLICT DO NOTHING',
      );
      for (const key of keys) insert.run(key, db.clock());
    },

    /**
     * The oldest files waiting, of the kinds asked for: photo files (`p/…`, L18) live in their
     * own storage, so they are only asked for when that storage is there.
     * @param {number} limit
     * @param {{ photos?: boolean, others?: boolean }} [kinds]
     * @returns {string[]}
     */
    pending(limit, { photos = true, others = true } = {}) {
      return db
        .prepare(
          `SELECT storage_key FROM file_removals
           WHERE (? OR storage_key NOT LIKE 'p/%') AND (? OR storage_key LIKE 'p/%')
           ORDER BY created_at LIMIT ?`,
        )
        .all(photos ? 1 : 0, others ? 1 : 0, limit)
        .map((r) => String(r.storage_key));
    },

    /**
     * How many photo files (or how many other files) are waiting.
     * @param {boolean} photos
     */
    count(photos) {
      return Number(
        db
          .prepare(`SELECT COUNT(*) AS n FROM file_removals WHERE (storage_key LIKE 'p/%') = ?`)
          .get(photos ? 1 : 0)?.n ?? 0,
      );
    },

    /** @param {string} key */
    done(key) {
      db.prepare('DELETE FROM file_removals WHERE storage_key = ?').run(key);
    },
  };
}
