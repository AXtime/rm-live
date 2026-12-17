// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {object} SessionRow
 * @property {string} id SHA-256 of the cookie token.
 * @property {number} userId
 * @property {string} host The host name it was created on.
 * @property {number} createdAt
 * @property {number} expiresAt
 * @property {number} lastSeenAt
 */

/** @param {import('../sqlite.js').Db} db */
export function sessionsRepo(db) {
  return {
    /** @param {{ id: string, userId: number, host: string, expiresAt: number, userAgent?: string | null }} s */
    insert(s) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO sessions (id, user_id, host, user_agent, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(s.id, s.userId, s.host, s.userAgent ?? null, now, s.expiresAt, now);
    },

    /**
     * How many live sessions an account has and when one was last used (site admin, L24).
     * @param {number} userId @param {number} now
     * @returns {{ count: number, lastSeenAt: number | null }}
     */
    summaryForUser(userId, now) {
      const row = /** @type {any} */ (
        db
          .prepare(
            `SELECT COUNT(*) AS n, MAX(last_seen_at) AS last FROM sessions
             WHERE user_id = ? AND expires_at > ?`,
          )
          .get(userId, now)
      );
      return { count: Number(row.n), lastSeenAt: row.last == null ? null : Number(row.last) };
    },

    /** @param {string} id @returns {SessionRow | null} */
    get(id) {
      const row = db
        .prepare(
          `SELECT id, user_id, host, created_at, expires_at, last_seen_at FROM sessions
           WHERE id = ?`,
        )
        .get(id);
      if (!row) return null;
      return {
        id: String(row.id),
        userId: Number(row.user_id),
        host: String(row.host),
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
        lastSeenAt: Number(row.last_seen_at),
      };
    },

    /** @param {string} id @param {number} lastSeenAt @param {number} expiresAt */
    touch(id, lastSeenAt, expiresAt) {
      db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(
        lastSeenAt,
        expiresAt,
        id,
      );
    },

    /** @param {string} id */
    remove(id) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    },

    /** @param {number} userId @returns {number} Sessions removed. */
    removeForUser(userId) {
      return Number(db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes);
    },

    /** @param {number} userId @param {string} keepId @returns {number} Sessions removed. */
    removeForUserExcept(userId, keepId) {
      return Number(
        db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(userId, keepId)
          .changes,
      );
    },

    /** @param {number} now @returns {number} Sessions removed. */
    removeExpired(now) {
      return Number(db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now).changes);
    },
  };
}
