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

    /** @param {number} limit @returns {string[]} */
    pending(limit) {
      return db
        .prepare('SELECT storage_key FROM file_removals ORDER BY created_at LIMIT ?')
        .all(limit)
        .map((r) => String(r.storage_key));
    },

    /** @param {string} key */
    done(key) {
      db.prepare('DELETE FROM file_removals WHERE storage_key = ?').run(key);
    },
  };
}
