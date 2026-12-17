// SPDX-License-Identifier: AGPL-3.0-only

/** @typedef {'verify' | 'reset'} TokenPurpose */

/**
 * @typedef {object} EmailToken
 * @property {string} id SHA-256 of the token in the link.
 * @property {number} userId
 * @property {TokenPurpose} purpose
 * @property {string} email
 * @property {number} expiresAt
 * @property {number | null} usedAt
 */

/** @param {import('../sqlite.js').Db} db */
export function emailTokensRepo(db) {
  return {
    /**
     * Store a new token, replacing any unused one of the same purpose for the user.
     * @param {{ id: string, userId: number, purpose: TokenPurpose, email: string, expiresAt: number }} t
     */
    replace(t) {
      db.prepare(
        'DELETE FROM email_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL',
      ).run(t.userId, t.purpose);
      db.prepare(
        `INSERT INTO email_tokens (id, user_id, purpose, email, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(t.id, t.userId, t.purpose, t.email, db.clock(), t.expiresAt);
    },

    /** @param {string} id @returns {EmailToken | null} */
    get(id) {
      const row = db
        .prepare(
          'SELECT id, user_id, purpose, email, expires_at, used_at FROM email_tokens WHERE id = ?',
        )
        .get(id);
      if (!row) return null;
      return {
        id: String(row.id),
        userId: Number(row.user_id),
        purpose: /** @type {TokenPurpose} */ (String(row.purpose)),
        email: String(row.email),
        expiresAt: Number(row.expires_at),
        usedAt: row.used_at == null ? null : Number(row.used_at),
      };
    },

    /**
     * Mark a token used. Returns false when it was already used (two clicks racing).
     * @param {string} id
     * @returns {boolean}
     */
    markUsed(id) {
      return (
        Number(
          db
            .prepare('UPDATE email_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL')
            .run(db.clock(), id).changes,
        ) === 1
      );
    },

    /** @param {number} userId @param {TokenPurpose} purpose */
    removeUnused(userId, purpose) {
      db.prepare(
        'DELETE FROM email_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL',
      ).run(userId, purpose);
    },

    /**
     * A new address waiting for its owner to confirm it (L24): an unused verify link sent to an
     * address the account doesn't have yet.
     * @param {number} userId @param {string} current The account's address now.
     * @param {number} now
     * @returns {string | null}
     */
    pendingEmail(userId, current, now) {
      const row = db
        .prepare(
          `SELECT email FROM email_tokens WHERE user_id = ? AND purpose = 'verify'
             AND used_at IS NULL AND expires_at > ? AND email <> ? ORDER BY created_at DESC LIMIT 1`,
        )
        .get(userId, now, current);
      return row ? String(row.email) : null;
    },

    /** @param {number} now @returns {number} Expired or used tokens older than a day removed. */
    purge(now) {
      return Number(
        db
          .prepare('DELETE FROM email_tokens WHERE expires_at <= ? OR used_at <= ?')
          .run(now, now - 24 * 60 * 60 * 1000).changes,
      );
    },
  };
}
