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

/**
 * Groups of history actions for the site admin's filter (L27), by the start of the action.
 * @type {Record<string, string[]>}
 */
export const AUDIT_GROUPS = {
  clubs: ['club.', 'old_results.'],
  people: ['person.', 'invitation.', 'rejoin.'],
  accounts: ['user.'],
  keys: ['key.', 'rm2key.', 'install.'],
  data: ['event.', 'report.', 'photo.', 'backup.', 'storage.', 'capture.'],
  mail: ['site.'],
};

/** @typedef {keyof typeof AUDIT_GROUPS} AuditGroup */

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
  /**
   * Every address an account has had: its address now and those in its own email changes.
   * @param {number} userId @param {string} email
   * @returns {Set<string>}
   */
  function addressesOf(userId, email) {
    const emails = new Set([email]);
    const rows = db
      .prepare(
        `SELECT detail FROM audit_log WHERE action = 'user.email_changed'
           AND json_extract(detail, '$.userId') = ?`,
      )
      .all(userId);
    for (const row of rows) {
      const d = JSON.parse(String(row.detail));
      for (const k of ['email', 'newEmail']) if (typeof d[k] === 'string') emails.add(d[k]);
    }
    return emails;
  }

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
     * Entries by an account or about it, newest first (L24): its own actions, entries carrying
     * its id, and older entries without an id that name an address it has had.
     * @param {number} userId @param {string} email Its address now.
     * @param {{ limit?: number }} [options]
     */
    listForPerson(userId, email, { limit = 50 } = {}) {
      const emails = [...addressesOf(userId, email)];
      return db
        .prepare(
          `SELECT a.id, a.club_id, c.slug AS club_slug, a.user_id, u.name AS user_name, a.action,
             a.detail, a.ip, a.created_at
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
             LEFT JOIN clubs c ON c.id = a.club_id
           WHERE a.user_id = ? OR json_extract(a.detail, '$.userId') = ?
             OR (json_extract(a.detail, '$.userId') IS NULL
               AND json_extract(a.detail, '$.email') IN (SELECT value FROM json_each(?)))
           ORDER BY a.id DESC LIMIT ?`,
        )
        .all(userId, userId, JSON.stringify(emails), limit)
        .map(toSiteEntry);
    },

    /**
     * Before an account is deleted (L24): what it did stays in the history as done by "deleted
     * account", and entries about it lose its name and addresses. An entry is about it when it
     * carries its id, or (older entries without an id) names one of its addresses that no other
     * account uses now; an entry about someone else is never touched.
     * @param {number} userId @param {string} email Its address now.
     */
    forgetPerson(userId, email) {
      // Read before the entries below are rewritten: the email changes name the addresses.
      const emails = addressesOf(userId, email);
      const forget = `UPDATE audit_log SET detail = json_replace(detail, '$.name', ?, '$.email', ?,
           '$.newEmail', ?)`;
      db.prepare(`${forget} WHERE json_extract(detail, '$.userId') = ?`).run(
        DELETED,
        DELETED,
        DELETED,
        userId,
      );
      const byAddress = db.prepare(
        `${forget} WHERE json_extract(detail, '$.userId') IS NULL
           AND json_extract(detail, '$.email') = ?`,
      );
      const takenByOther = db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?');
      for (const e of emails) {
        if (takenByOther.get(e, userId)) continue;
        byAddress.run(DELETED, DELETED, DELETED, e);
      }
      db.prepare(
        `UPDATE audit_log SET detail = json_set(detail, '$.actor', ?) WHERE user_id = ?`,
      ).run(DELETED, userId);
    },

    /**
     * Every club's history and the site's own, newest first, with names (site admin, L9). The
     * site admin sees the IP address too. Filters (L27): one club, one account (what it did or
     * what was done about it), a group of actions, and a date range.
     * @param {{ limit?: number, before?: number, clubId?: number, userId?: number,
     *   group?: AuditGroup, from?: number, to?: number }} [options] `from` and `to` in ms, `to`
     *   not included.
     */
    listAll({ limit = 100, before, clubId, userId, group, from, to } = {}) {
      const where = ['a.id < ?'];
      /** @type {(string | number)[]} */
      const params = [before ?? Number.MAX_SAFE_INTEGER];
      if (clubId !== undefined) {
        where.push('a.club_id = ?');
        params.push(clubId);
      }
      if (userId !== undefined) {
        // A deleted account's own deletion names it as `detail.id` (the site admin did it).
        where.push(`(a.user_id = ? OR json_extract(a.detail, '$.userId') = ?
          OR (a.action = 'user.deleted' AND json_extract(a.detail, '$.id') = ?))`);
        params.push(userId, userId, userId);
      }
      if (group) {
        const prefixes = AUDIT_GROUPS[group];
        where.push(`(${prefixes.map(() => "a.action LIKE ? ESCAPE '\\'").join(' OR ')})`);
        for (const p of prefixes) params.push(`${p.replaceAll('_', '\\_')}%`);
      }
      if (from !== undefined) {
        where.push('a.created_at >= ?');
        params.push(from);
      }
      if (to !== undefined) {
        where.push('a.created_at < ?');
        params.push(to);
      }
      params.push(limit);
      return db
        .prepare(
          `SELECT a.id, a.club_id, c.slug AS club_slug, a.user_id, u.name AS user_name, a.action,
             a.detail, a.ip, a.created_at
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
             LEFT JOIN clubs c ON c.id = a.club_id
           WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ?`,
        )
        .all(...params)
        .map(toSiteEntry);
    },
  };
}
