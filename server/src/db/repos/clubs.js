// SPDX-License-Identifier: AGPL-3.0-only

/** @typedef {'pending' | 'active' | 'suspended'} ClubStatus */

/**
 * @typedef {object} Club
 * @property {number} id
 * @property {string} slug
 * @property {string} name
 * @property {string} shortName
 * @property {string | null} website
 * @property {string | null} nationalBody
 * @property {string} timeZone
 * @property {ClubStatus} status
 * @property {string} nameKey
 * @property {string} shortNameKey
 * @property {string | null} websiteHost
 * @property {number | null} createdBy
 * @property {number} createdAt
 * @property {boolean} unclaimed Brought from the old site and not claimed yet (L11).
 * @property {boolean} oldResultsShown The club chose to show what came from the old site.
 */

const COLUMNS = `id, slug, name, short_name, website, national_body, time_zone, status, name_key,
  short_name_key, website_host, created_by, created_at, unclaimed, old_results_shown`;

/** @param {Record<string, any>} row @returns {Club} */
function toClub(row) {
  return {
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name),
    shortName: String(row.short_name),
    website: row.website == null ? null : String(row.website),
    nationalBody: row.national_body == null ? null : String(row.national_body),
    timeZone: String(row.time_zone),
    status: /** @type {ClubStatus} */ (String(row.status)),
    nameKey: String(row.name_key),
    shortNameKey: String(row.short_name_key),
    websiteHost: row.website_host == null ? null : String(row.website_host),
    createdBy: row.created_by == null ? null : Number(row.created_by),
    createdAt: Number(row.created_at),
    unclaimed: row.unclaimed === 1,
    oldResultsShown: row.old_results_shown === 1,
  };
}

/** @param {import('../sqlite.js').Db} db */
export function clubsRepo(db) {
  return {
    /**
     * @param {Omit<Club, 'id' | 'createdAt' | 'unclaimed' | 'oldResultsShown'>} c
     * @returns {Club}
     */
    insert(c) {
      const now = db.clock();
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO clubs (slug, name, short_name, website, national_body, time_zone, status,
             name_key, short_name_key, website_host, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          c.slug,
          c.name,
          c.shortName,
          c.website,
          c.nationalBody,
          c.timeZone,
          c.status,
          c.nameKey,
          c.shortNameKey,
          c.websiteHost,
          c.createdBy,
          now,
          now,
        );
      return /** @type {Club} */ (this.getById(Number(lastInsertRowid)));
    },

    /** @param {number} id @returns {Club | null} */
    getById(id) {
      const row = db.prepare(`SELECT ${COLUMNS} FROM clubs WHERE id = ?`).get(id);
      return row ? toClub(row) : null;
    },

    /** @param {string} slug @returns {Club | null} */
    getBySlug(slug) {
      const row = db.prepare(`SELECT ${COLUMNS} FROM clubs WHERE slug = ?`).get(slug);
      return row ? toClub(row) : null;
    },

    /**
     * Whether a slug is taken by a club, now or within its rename grace period.
     * @param {string} slug
     */
    slugTaken(slug) {
      return (
        db.prepare('SELECT 1 FROM clubs WHERE slug = ?').get(slug) !== undefined ||
        db.prepare('SELECT 1 FROM club_slug_history WHERE slug = ?').get(slug) !== undefined
      );
    },

    /**
     * Every club that isn't suspended, for the duplicate check.
     * @returns {Club[]}
     */
    listForMatching() {
      return db
        .prepare(`SELECT ${COLUMNS} FROM clubs WHERE status != 'suspended' ORDER BY id`)
        .all()
        .map(toClub);
    },

    /** @returns {Club[]} Active clubs, for the host map. */
    listActive() {
      return db
        .prepare(`SELECT ${COLUMNS} FROM clubs WHERE status = 'active' ORDER BY id`)
        .all()
        .map(toClub);
    },

    /**
     * Note which RM version last sent results (Q-07: only the version and when).
     * @param {number} id
     * @param {string} rmVersion
     */
    seenRm(id, rmVersion) {
      db.prepare('UPDATE clubs SET rm_version = ?, rm_seen_at = ? WHERE id = ?').run(
        rmVersion,
        db.clock(),
        id,
      );
    },

    /**
     * Change a club's details (L8). The slug stays: it is the club's address.
     * @param {number} id
     * @param {Pick<Club, 'name' | 'shortName' | 'website' | 'nationalBody' | 'timeZone' | 'nameKey' | 'shortNameKey' | 'websiteHost'>} d
     */
    updateDetails(id, d) {
      db.prepare(
        `UPDATE clubs SET name = ?, short_name = ?, website = ?, national_body = ?, time_zone = ?,
           name_key = ?, short_name_key = ?, website_host = ?, updated_at = ? WHERE id = ?`,
      ).run(
        d.name,
        d.shortName,
        d.website,
        d.nationalBody,
        d.timeZone,
        d.nameKey,
        d.shortNameKey,
        d.websiteHost,
        db.clock(),
        id,
      );
    },

    /**
     * Every club with what the site admin needs at a glance (L9): status, the RM version that
     * last sent results and when (Q-07), and counts.
     */
    listForSiteAdmin() {
      return db
        .prepare(
          `SELECT ${COLUMNS}, rm_version, rm_seen_at,
             (SELECT COUNT(*) FROM memberships m WHERE m.club_id = clubs.id) AS people,
             (SELECT COUNT(*) FROM events e WHERE e.club_id = clubs.id AND e.removed_at IS NULL) AS events,
             (SELECT COUNT(*) FROM reports r WHERE r.club_id = clubs.id) AS reports,
             (SELECT COUNT(*) FROM backups b WHERE b.club_id = clubs.id) AS backups,
             (SELECT COALESCE(SUM(size), 0) FROM backups b WHERE b.club_id = clubs.id) AS backup_bytes
           FROM clubs ORDER BY name`,
        )
        .all()
        .map((row) => ({
          ...toClub(row),
          rmVersion: row.rm_version == null ? null : String(row.rm_version),
          rmSeenAt: row.rm_seen_at == null ? null : Number(row.rm_seen_at),
          people: Number(row.people),
          events: Number(row.events),
          reports: Number(row.reports),
          backups: Number(row.backups),
          backupBytes: Number(row.backup_bytes),
        }));
    },

    /** @param {number} id @param {ClubStatus} status */
    setStatus(id, status) {
      db.prepare('UPDATE clubs SET status = ?, updated_at = ? WHERE id = ?').run(
        status,
        db.clock(),
        id,
      );
    },

    /** @param {number} id */
    remove(id) {
      db.prepare('DELETE FROM clubs WHERE id = ?').run(id);
    },
  };
}
