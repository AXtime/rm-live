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
 */

const COLUMNS = `id, slug, name, short_name, website, national_body, time_zone, status, name_key,
  short_name_key, website_host, created_by, created_at`;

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
  };
}

/** @param {import('../sqlite.js').Db} db */
export function clubsRepo(db) {
  return {
    /**
     * @param {Omit<Club, 'id' | 'createdAt'>} c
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
