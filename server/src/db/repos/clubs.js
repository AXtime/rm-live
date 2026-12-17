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

    /**
     * Give a club a new address (L25). The old one goes to the club's slug history: it keeps
     * redirecting to the new one and no other club can take it. Moving back to an address the
     * club had before takes it out of the history.
     * @param {number} id @param {string} slug The new address, already checked as free.
     */
    changeSlug(id, slug) {
      const club = this.getById(id);
      if (!club || club.slug === slug) return;
      const now = db.clock();
      db.prepare('DELETE FROM club_slug_history WHERE slug = ? AND club_id = ?').run(slug, id);
      db.prepare('INSERT INTO club_slug_history (slug, club_id, released_at) VALUES (?, ?, ?)').run(
        club.slug,
        id,
        now,
      );
      db.prepare('UPDATE clubs SET slug = ?, updated_at = ? WHERE id = ?').run(slug, now, id);
    },

    /**
     * Whether the club itself used this address before (it may move back to it).
     * @param {number} id @param {string} slug
     */
    hadSlug(id, slug) {
      return (
        db
          .prepare('SELECT 1 FROM club_slug_history WHERE slug = ? AND club_id = ?')
          .get(slug, id) !== undefined
      );
    },

    /**
     * Old addresses of active clubs and where they point now, for redirects (L25).
     * @returns {{ from: string, to: string }[]}
     */
    activeRedirects() {
      return db
        .prepare(
          `SELECT h.slug AS old_slug, c.slug FROM club_slug_history h JOIN clubs c ON c.id = h.club_id
           WHERE c.status = 'active'`,
        )
        .all()
        .map((row) => ({ from: String(row.old_slug), to: String(row.slug) }));
    },

    /**
     * What the site admin's club page shows besides the club itself (L25).
     * @param {number} id
     */
    siteAdminDetail(id) {
      /** @param {string} sql */
      const n = (sql) => Number(/** @type {any} */ (db.prepare(sql).get(id)).n);
      const last = db
        .prepare(
          `SELECT name, date FROM events WHERE club_id = ? AND removed_at IS NULL
           ORDER BY date DESC, id DESC LIMIT 1`,
        )
        .get(id);
      const row = /** @type {any} */ (
        db.prepare('SELECT rm_version, rm_seen_at FROM clubs WHERE id = ?').get(id)
      );
      return {
        rmVersion: row?.rm_version == null ? null : String(row.rm_version),
        rmSeenAt: row?.rm_seen_at == null ? null : Number(row.rm_seen_at),
        oldSlugs: db
          .prepare('SELECT slug FROM club_slug_history WHERE club_id = ? ORDER BY released_at DESC')
          .all(id)
          .map((r) => String(r.slug)),
        events: n('SELECT COUNT(*) AS n FROM events WHERE club_id = ? AND removed_at IS NULL'),
        importedEvents: n(
          'SELECT COUNT(*) AS n FROM events WHERE club_id = ? AND imported = 1 AND removed_at IS NULL',
        ),
        lastEvent: last ? { name: String(last.name), date: String(last.date) } : null,
        reports: n('SELECT COUNT(*) AS n FROM reports WHERE club_id = ?'),
        backups: n('SELECT COUNT(*) AS n FROM backups WHERE club_id = ?'),
        backupBytes: n('SELECT COALESCE(SUM(size), 0) AS n FROM backups WHERE club_id = ?'),
        photoBytes: n('SELECT COALESCE(SUM(bytes), 0) AS n FROM photo_blobs WHERE club_id = ?'),
        photoBackupBytes: n(
          'SELECT COALESCE(SUM(bytes), 0) AS n FROM photo_backups WHERE club_id = ?',
        ),
      };
    },

    /** @param {number} id */
    remove(id) {
      db.prepare('DELETE FROM clubs WHERE id = ?').run(id);
    },
  };
}
