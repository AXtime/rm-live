// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A posted results report. The HTML is in file storage.
 * @typedef {object} Report
 * @property {string} id
 * @property {number} clubId
 * @property {string} rmEventId
 * @property {string} name
 * @property {string} season
 * @property {number} eventNumber
 * @property {string} eventDate YYYY-MM-DD or ''.
 * @property {string} storageKey
 * @property {number} size
 * @property {number} createdAt
 * @property {number} updatedAt
 */

const COLUMNS = `id, club_id, rm_event_id, name, season, event_number, event_date, storage_key, size,
  created_at, updated_at`;

/** Not from the old site, unless its club chose to show that (L11). */
const PUBLIC = `(imported = 0 OR club_id IN (SELECT id FROM clubs WHERE old_results_shown = 1))`;

/** The season a report is grouped under: its season, else its event's year, else 'Other'. */
const SEASON_KEY = `(CASE WHEN season <> '' THEN season
  WHEN event_date <> '' THEN substr(event_date, 1, 4) ELSE 'Other' END)`;

/** @param {Record<string, any>} row @returns {Report} */
function toReport(row) {
  return {
    id: String(row.id),
    clubId: Number(row.club_id),
    rmEventId: String(row.rm_event_id),
    name: String(row.name),
    season: String(row.season),
    eventNumber: Number(row.event_number),
    eventDate: String(row.event_date),
    storageKey: String(row.storage_key),
    size: Number(row.size),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function reportsRepo(db) {
  return {
    /** @param {number} clubId @param {string} rmEventId @returns {Report | null} */
    forEvent(clubId, rmEventId) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM reports WHERE club_id = ? AND rm_event_id = ?`)
        .get(clubId, rmEventId);
      return row ? toReport(row) : null;
    },

    /** One of the club's reports. @param {number} clubId @param {string} id @returns {Report | null} */
    get(clubId, id) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM reports WHERE club_id = ? AND id = ?`)
        .get(clubId, id);
      return row ? toReport(row) : null;
    },

    /**
     * Add a report, or update the club's report for the same RM event (keeping its id).
     * @param {Omit<Report, 'createdAt' | 'updatedAt'>} r
     * @returns {Report}
     */
    save(r) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO reports (id, club_id, rm_event_id, name, season, event_number, event_date,
           storage_key, size, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (club_id, rm_event_id) DO UPDATE SET name = excluded.name,
           season = excluded.season, event_number = excluded.event_number,
           event_date = excluded.event_date, storage_key = excluded.storage_key,
           size = excluded.size, updated_at = excluded.updated_at`,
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
        now,
        now,
      );
      return /** @type {Report} */ (this.forEvent(r.clubId, r.rmEventId));
    },

    /**
     * One of the club's reports, if the public may see it (L11: not from the old site unless
     * the club chose to show that).
     * @param {number} clubId @param {string} id @returns {Report | null}
     */
    getPublic(clubId, id) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM reports WHERE club_id = ? AND id = ? AND ${PUBLIC}`)
        .get(clubId, id);
      return row ? toReport(row) : null;
    },

    /**
     * The club's reports the public may see, newest first.
     * @param {number} clubId
     * @param {number} limit
     * @returns {Report[]}
     */
    listPublic(clubId, limit) {
      return db
        .prepare(
          `SELECT ${COLUMNS} FROM reports WHERE club_id = ? AND ${PUBLIC}
           ORDER BY updated_at DESC, id LIMIT ?`,
        )
        .all(clubId, limit)
        .map(toReport);
    },

    /**
     * The club's reports the public may see from one season (by `SEASON_KEY`), latest event
     * first.
     * @param {number} clubId
     * @param {string} season
     * @param {number} limit
     * @returns {Report[]}
     */
    listPublicInSeason(clubId, season, limit) {
      return db
        .prepare(
          `SELECT ${COLUMNS} FROM reports WHERE club_id = ? AND ${PUBLIC} AND ${SEASON_KEY} = ?
           ORDER BY event_date DESC, event_number DESC, updated_at DESC, id LIMIT ?`,
        )
        .all(clubId, season, limit)
        .map(toReport);
    },

    /**
     * The seasons of the club's public reports with how many each has, newest season first: the
     * club home's results archive, however many sheets the club posted. Ordered by their latest
     * event, as the event seasons are, so sheets without a date ('Other') come last.
     * @param {number} clubId
     * @returns {{ season: string, reports: number }[]}
     */
    publicSeasons(clubId) {
      return db
        .prepare(
          `SELECT ${SEASON_KEY} AS season, COUNT(*) AS reports FROM reports
           WHERE club_id = ? AND ${PUBLIC} GROUP BY 1
           ORDER BY MAX(event_date) DESC, season = 'Other' AND MAX(event_date) = '', 1 DESC`,
        )
        .all(clubId)
        .map((r) => ({ season: String(r.season), reports: Number(r.reports) }));
    },

    /**
     * The club's reports, newest first.
     * @param {number} clubId
     * @param {number} limit
     * @returns {Report[]}
     */
    listForClub(clubId, limit) {
      return db
        .prepare(
          `SELECT ${COLUMNS} FROM reports WHERE club_id = ?
           ORDER BY updated_at DESC, id LIMIT ?`,
        )
        .all(clubId, limit)
        .map(toReport);
    },

    /**
     * How many reports the public lists would show since a time, with no limit (the home page's
     * "results this week").
     * @param {number} since @returns {number}
     */
    countRecent(since) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS n FROM reports r JOIN clubs c ON c.id = r.club_id
           WHERE c.status = 'active' AND (r.imported = 0 OR c.old_results_shown = 1)
             AND r.updated_at >= ?`,
        )
        .get(since);
      return Number(row?.n ?? 0);
    },

    /**
     * Reports of active clubs posted since a time, newest first, with their club.
     * @param {number} since Epoch ms.
     * @param {number} limit
     * @returns {(Report & { clubSlug: string, clubName: string })[]}
     */
    recent(since, limit) {
      return db
        .prepare(
          `SELECT ${COLUMNS.split(',')
            .map((c) => `r.${c.trim()}`)
            .join(', ')}, c.slug AS club_slug, c.name AS club_name
           FROM reports r JOIN clubs c ON c.id = r.club_id
           WHERE c.status = 'active' AND (r.imported = 0 OR c.old_results_shown = 1)
             AND r.updated_at >= ?
           ORDER BY r.updated_at DESC, r.id LIMIT ?`,
        )
        .all(since, limit)
        .map((row) => ({
          ...toReport(row),
          clubSlug: String(row.club_slug),
          clubName: String(row.club_name),
        }));
    },

    /**
     * Delete a report only while it still points at `storageKey`.
     * @param {number} clubId @param {string} id @param {string} storageKey
     * @returns {boolean} Whether it was deleted.
     */
    removeIfFile(clubId, id, storageKey) {
      return (
        db
          .prepare('DELETE FROM reports WHERE club_id = ? AND id = ? AND storage_key = ?')
          .run(clubId, id, storageKey).changes > 0
      );
    },

    /** @param {number} clubId @param {string} id @returns {boolean} Whether it existed. */
    remove(clubId, id) {
      return (
        db.prepare('DELETE FROM reports WHERE club_id = ? AND id = ?').run(clubId, id).changes > 0
      );
    },
  };
}
