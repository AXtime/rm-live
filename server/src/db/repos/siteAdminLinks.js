// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A set-password link from the site-admin command (L17).
 * @typedef {object} SiteAdminLink
 * @property {string} id SHA-256 of the token in the link.
 * @property {number} userId
 * @property {string} email
 * @property {number} expiresAt
 * @property {number | null} usedAt
 */

/** @param {import('../sqlite.js').Db} db */
export function siteAdminLinksRepo(db) {
  return {
    /**
     * Store a new link, replacing any unused one for the account.
     * @param {{ id: string, userId: number, email: string, expiresAt: number }} l
     */
    replace(l) {
      db.prepare('DELETE FROM site_admin_links WHERE user_id = ? AND used_at IS NULL').run(
        l.userId,
      );
      db.prepare(
        `INSERT INTO site_admin_links (id, user_id, email, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(l.id, l.userId, l.email, db.clock(), l.expiresAt);
    },

    /** @param {string} id @returns {SiteAdminLink | null} */
    get(id) {
      const row = db
        .prepare(
          'SELECT id, user_id, email, expires_at, used_at FROM site_admin_links WHERE id = ?',
        )
        .get(id);
      if (!row) return null;
      return {
        id: String(row.id),
        userId: Number(row.user_id),
        email: String(row.email),
        expiresAt: Number(row.expires_at),
        usedAt: row.used_at == null ? null : Number(row.used_at),
      };
    },

    /**
     * Unused, unexpired links, with their account's address (for `site-admins`).
     * @returns {{ email: string, name: string, expiresAt: number }[]}
     */
    listWaiting() {
      return db
        .prepare(
          `SELECT u.email, u.name, l.expires_at FROM site_admin_links l
             JOIN users u ON u.id = l.user_id
           WHERE l.used_at IS NULL AND l.expires_at > ? ORDER BY l.created_at`,
        )
        .all(db.clock())
        .map((row) => ({
          email: String(row.email),
          name: String(row.name),
          expiresAt: Number(row.expires_at),
        }));
    },

    /**
     * Mark a link used. Returns false when it was already used (two clicks racing).
     * @param {string} id
     * @returns {boolean}
     */
    markUsed(id) {
      return (
        Number(
          db
            .prepare('UPDATE site_admin_links SET used_at = ? WHERE id = ? AND used_at IS NULL')
            .run(db.clock(), id).changes,
        ) === 1
      );
    },

    /**
     * @param {number} userId
     * @returns {number} How many unused links went.
     */
    removeUnused(userId) {
      return Number(
        db.prepare('DELETE FROM site_admin_links WHERE user_id = ? AND used_at IS NULL').run(userId)
          .changes,
      );
    },

    /** @param {number} now @returns {number} Expired or used links older than a day removed. */
    purge(now) {
      return Number(
        db
          .prepare('DELETE FROM site_admin_links WHERE expires_at <= ? OR used_at <= ?')
          .run(now, now - 24 * 60 * 60 * 1000).changes,
      );
    },
  };
}
