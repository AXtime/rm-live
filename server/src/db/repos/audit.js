// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {object} AuditEntry
 * @property {number} id
 * @property {number | null} clubId
 * @property {number | null} userId
 * @property {string | null} userName
 * @property {string} action
 * @property {Record<string, unknown>} detail
 * @property {number} createdAt
 */

/** What the history shows in place of an account that was deleted (L24). */
export const DELETED = 'deleted account';

/** @param {Record<string, any>} row */
function toSiteEntry(row) {
  const detail = JSON.parse(String(row.detail));
  return {
    id: Number(row.id),
    clubId: row.club_id == null ? null : Number(row.club_id),
    clubSlug: row.club_slug == null ? null : String(row.club_slug),
    userId: row.user_id == null ? null : Number(row.user_id),
    userName:
      row.user_name == null ? (detail.actor === DELETED ? DELETED : null) : String(row.user_name),
    action: String(row.action),
    detail,
    ip: row.ip == null ? null : String(row.ip),
    createdAt: Number(row.created_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function auditRepo(db) {
  return {
    /**
     * @param {{ clubId: number | null, userId: number | null, action: string, detail?: Record<string, unknown>, ip?: string | null }} e
     */
    add({ clubId, userId, action, detail = {}, ip = null }) {
      db.prepare(
        'INSERT INTO audit_log (club_id, user_id, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(clubId, userId, action, JSON.stringify(detail), ip, db.clock());
    },

    /**
     * Newest first. The IP address is kept for the site admin and not returned here.
     * @param {number} clubId
     * @param {{ limit?: number, before?: number }} [options] `before` is an entry id.
     * @returns {AuditEntry[]}
     */
    listForClub(clubId, { limit = 50, before } = {}) {
      return db
        .prepare(
          `SELECT a.id, a.club_id, a.user_id, u.name AS user_name, a.action, a.detail, a.created_at
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
           WHERE a.club_id = ? AND a.id < ? ORDER BY a.id DESC LIMIT ?`,
        )
        .all(clubId, before ?? Number.MAX_SAFE_INTEGER, limit)
        .map((row) => ({
          id: Number(row.id),
          clubId: row.club_id == null ? null : Number(row.club_id),
          userId: row.user_id == null ? null : Number(row.user_id),
          userName:
            row.user_name == null
              ? JSON.parse(String(row.detail)).actor === DELETED
                ? DELETED
                : null
              : String(row.user_name),
          action: String(row.action),
          detail: JSON.parse(String(row.detail)),
          createdAt: Number(row.created_at),
        }));
    },

    /**
     * Entries by an account or about it (its id or address in the detail), newest first (L24).
     * @param {number} userId @param {string} email
     * @param {{ limit?: number }} [options]
     */
    listForPerson(userId, email, { limit = 50 } = {}) {
      return db
        .prepare(
          `SELECT a.id, a.club_id, c.slug AS club_slug, a.user_id, u.name AS user_name, a.action,
             a.detail, a.ip, a.created_at
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
             LEFT JOIN clubs c ON c.id = a.club_id
           WHERE a.user_id = ? OR json_extract(a.detail, '$.userId') = ?
             OR json_extract(a.detail, '$.email') = ?
           ORDER BY a.id DESC LIMIT ?`,
        )
        .all(userId, userId, email, limit)
        .map(toSiteEntry);
    },

    /**
     * Before an account is deleted (L24): what it did stays in the history as done by "deleted
     * account", and entries about it (by its id, or any address it has had) lose its name and
     * addresses.
     * @param {number} userId @param {string} email Its address now.
     */
    forgetPerson(userId, email) {
      const emails = new Set([email]);
      const about = db
        // Only entries about the person: ones they made about someone else name that person.
        .prepare(`SELECT detail FROM audit_log WHERE json_extract(detail, '$.userId') = ?`)
        .all(userId);
      for (const row of about) {
        const d = JSON.parse(String(row.detail));
        for (const k of ['email', 'newEmail']) if (typeof d[k] === 'string') emails.add(d[k]);
      }
      const forget = db.prepare(
        `UPDATE audit_log SET detail = json_replace(detail, '$.name', ?, '$.email', ?,
           '$.newEmail', ?)
         WHERE json_extract(detail, '$.userId') = ? OR json_extract(detail, '$.email') = ?
           OR json_extract(detail, '$.newEmail') = ?`,
      );
      // An entry the person made about someone else keeps that person's name: only entries with
      // the person's id or one of their addresses are rewritten.
      for (const e of emails) forget.run(DELETED, DELETED, DELETED, userId, e, e);
      db.prepare(
        `UPDATE audit_log SET detail = json_set(detail, '$.actor', ?) WHERE user_id = ?`,
      ).run(DELETED, userId);
    },

    /**
     * Every club's history and the site's own, newest first, with names (site admin, L9). The
     * site admin sees the IP address too.
     * @param {{ limit?: number, before?: number }} [options]
     */
    listAll({ limit = 100, before } = {}) {
      return db
        .prepare(
          `SELECT a.id, a.club_id, c.slug AS club_slug, a.user_id, u.name AS user_name, a.action,
             a.detail, a.ip, a.created_at
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
             LEFT JOIN clubs c ON c.id = a.club_id
           WHERE a.id < ? ORDER BY a.id DESC LIMIT ?`,
        )
        .all(before ?? Number.MAX_SAFE_INTEGER, limit)
        .map(toSiteEntry);
    },
  };
}
