// SPDX-License-Identifier: AGPL-3.0-only

/** @param {import('../sqlite.js').Db} db */
export function loginHandoffsRepo(db) {
  return {
    /** @param {{ id: string, userId: number, host: string, expiresAt: number }} h */
    insert({ id, userId, host, expiresAt }) {
      db.prepare(
        'INSERT INTO login_handoffs (id, user_id, host, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      ).run(id, userId, host, db.clock(), expiresAt);
    },

    /**
     * Use a handoff for `host`: the user id, or null when it is unknown, for another host,
     * expired or already used.
     * @param {string} id
     * @param {string} host
     * @returns {number | null}
     */
    consume(id, host) {
      const now = db.clock();
      const row = db
        .prepare(
          `UPDATE login_handoffs SET used_at = ? WHERE id = ? AND host = ? AND used_at IS NULL
             AND expires_at > ? RETURNING user_id`,
        )
        .get(now, id, host, now);
      return row ? Number(row.user_id) : null;
    },

    /**
     * Cancel the user's unused handoffs (when their sessions are revoked).
     * @param {number} userId
     */
    removeForUser(userId) {
      db.prepare('DELETE FROM login_handoffs WHERE user_id = ? AND used_at IS NULL').run(userId);
    },

    /** @param {number} now */
    purge(now) {
      return Number(
        db.prepare('DELETE FROM login_handoffs WHERE expires_at <= ?').run(now).changes,
      );
    },
  };
}
