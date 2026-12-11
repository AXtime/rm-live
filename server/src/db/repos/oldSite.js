// SPDX-License-Identifier: AGPL-3.0-only

/** A password hash that never matches: imported accounts set one through a reset link. */
export const NO_PASSWORD = '!old-site';

/**
 * What the import of the old live.axti.me (L11) and the claiming of its clubs need beyond the
 * other repos.
 * @param {import('../sqlite.js').Db} db
 */
export function oldSiteRepo(db) {
  return {
    /** @param {string} legacyId The old site's club id. @returns {number | null} */
    clubIdByLegacyId(legacyId) {
      const row = db
        .prepare('SELECT club_id FROM club_legacy_ids WHERE legacy_id = ?')
        .get(legacyId);
      return row ? Number(row.club_id) : null;
    },

    /** @param {number} clubId @returns {string[]} The old site's ids for the club. */
    legacyIdsOf(clubId) {
      return db
        .prepare('SELECT legacy_id FROM club_legacy_ids WHERE club_id = ? ORDER BY legacy_id')
        .all(clubId)
        .map((r) => String(r.legacy_id));
    },

    /**
     * The club's events from the old site, to let their viewers go when they are hidden again.
     * @param {number} clubId @returns {{ id: number, pathId: string }[]}
     */
    importedEvents(clubId) {
      return db
        .prepare(
          'SELECT id, path_id FROM events WHERE club_id = ? AND imported = 1 AND removed_at IS NULL',
        )
        .all(clubId)
        .map((r) => ({ id: Number(r.id), pathId: String(r.path_id) }));
    },

    /**
     * Mark a club as the old site's club `legacyId`; `unclaimed` for one the import made.
     * @param {number} clubId @param {string} legacyId @param {boolean} unclaimed
     */
    setLegacyClub(clubId, legacyId, unclaimed) {
      db.prepare('INSERT INTO club_legacy_ids (legacy_id, club_id) VALUES (?, ?)').run(
        legacyId,
        clubId,
      );
      db.prepare('UPDATE clubs SET unclaimed = ? WHERE id = ?').run(unclaimed ? 1 : 0, clubId);
    },

    /**
     * After the import made an event: its old name, its last change on the old site, and the
     * mark that keeps it off the public pages until the club shows old results.
     * @param {number} eventId @param {string} name @param {number | null} updatedAt
     */
    markEventImported(eventId, name, updatedAt) {
      db.prepare(
        'UPDATE events SET imported = 1, name = ?, updated_at = COALESCE(?, updated_at) WHERE id = ?',
      ).run(name, updatedAt, eventId);
    },

    /** @param {string} id @returns {boolean} */
    reportIdTaken(id) {
      return db.prepare('SELECT 1 FROM reports WHERE id = ?').get(id) !== undefined;
    },

    /**
     * A posted results report from the old site, with its old dates.
     * @param {{ id: string, clubId: number, rmEventId: string, name: string, season: string, eventNumber: number, eventDate: string, storageKey: string, size: number, postedAt: number }} r
     */
    insertReport(r) {
      db.prepare(
        `INSERT INTO reports (id, club_id, rm_event_id, name, season, event_number, event_date,
           storage_key, size, created_at, updated_at, imported)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      ).run(
        r.id,
        r.clubId,
        r.rmEventId,
        r.name,
        r.season,
        r.eventNumber,
        r.eventDate,
        r.storageKey,
        r.size,
        r.postedAt,
        r.postedAt,
      );
    },

    /** @param {string} legacyId @returns {number | null} */
    userIdByLegacyId(legacyId) {
      const row = db.prepare('SELECT id FROM users WHERE legacy_id = ?').get(legacyId);
      return row ? Number(row.id) : null;
    },

    /**
     * An account from the old site: no password and the email not confirmed, so nobody can use
     * it until the mailbox's owner takes it over with a reset link.
     * @param {{ email: string, name: string, legacyId: string, createdAt: number }} u
     * @returns {number} The new account's id.
     */
    insertUser(u) {
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO users (email, name, password_hash, email_verified_at, is_site_admin,
             created_at, updated_at, legacy_id) VALUES (?, ?, ?, NULL, 0, ?, ?, ?)`,
        )
        .run(u.email, u.name, NO_PASSWORD, u.createdAt, u.createdAt, u.legacyId);
      return Number(lastInsertRowid);
    },

    /**
     * How much the club has from the old site.
     * @param {number} clubId
     * @returns {{ events: number, reports: number }}
     */
    countOld(clubId) {
      const n = (/** @type {string} */ sql) =>
        Number(/** @type {any} */ (db.prepare(sql).get(clubId)).n);
      return {
        events: n(
          'SELECT COUNT(*) AS n FROM events WHERE club_id = ? AND imported = 1 AND removed_at IS NULL',
        ),
        reports: n('SELECT COUNT(*) AS n FROM reports WHERE club_id = ? AND imported = 1'),
      };
    },

    /** @param {number} clubId @param {boolean} shown */
    setOldResultsShown(clubId, shown) {
      db.prepare('UPDATE clubs SET old_results_shown = ? WHERE id = ?').run(shown ? 1 : 0, clubId);
    },

    /**
     * Give a club that is still unclaimed the address its new Admin chose. The import picked the
     * old one, and it was never served, so nothing needs to redirect from it.
     * @param {number} clubId @param {string} slug
     */
    setUnclaimedSlug(clubId, slug) {
      db.prepare('UPDATE clubs SET slug = ?, updated_at = ? WHERE id = ? AND unclaimed = 1').run(
        slug,
        db.clock(),
        clubId,
      );
    },

    /**
     * Put a claimed club live, with the time zone its new Admin chose.
     * @param {number} clubId @param {string} timeZone
     */
    claim(clubId, timeZone) {
      db.prepare(
        `UPDATE clubs SET status = 'active', unclaimed = 0, time_zone = ?, updated_at = ?
         WHERE id = ? AND unclaimed = 1`,
      ).run(timeZone, db.clock(), clubId);
    },

    /**
     * Where an old link goes (L11): the club, and for an event or report its new address, only
     * when the club is live and shows its old results. Null otherwise.
     * @param {string} legacyClubId
     */
    shownClub(legacyClubId) {
      const row = db
        .prepare(
          `SELECT c.id, c.slug FROM club_legacy_ids l JOIN clubs c ON c.id = l.club_id
           WHERE l.legacy_id = ? AND c.status = 'active' AND c.old_results_shown = 1`,
        )
        .get(legacyClubId);
      return row ? { id: Number(row.id), slug: String(row.slug) } : null;
    },

    /**
     * The new address of an old live page's event, when it may be shown.
     * @param {number} clubId @param {string} liveId @returns {string | null} Its path id.
     */
    shownEventPath(clubId, liveId) {
      const row = db
        .prepare(
          `SELECT path_id FROM events WHERE club_id = ? AND live_id = ? AND imported = 1
             AND removed_at IS NULL AND hidden = 0`,
        )
        .get(clubId, liveId);
      return row ? String(row.path_id) : null;
    },

    /** @param {string} reportId @returns {string | null} The club's slug. */
    shownReportClub(reportId) {
      const row = db
        .prepare(
          `SELECT c.slug FROM reports r JOIN clubs c ON c.id = r.club_id
           WHERE r.id = ? AND r.imported = 1 AND c.status = 'active' AND c.old_results_shown = 1`,
        )
        .get(reportId);
      return row ? String(row.slug) : null;
    },
  };
}
