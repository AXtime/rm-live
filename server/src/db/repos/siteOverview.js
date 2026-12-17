// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What needs the site admin, and how big the site is (L23 Overview).
 * @typedef {object} SiteOverview
 * @property {{ approvals: number, photoReports: number, clubsWithoutAdmin: { slug: string, name: string }[], unclaimedOldBackups: number }} todo
 * @property {{ active: number, pending: number, unclaimed: number, suspended: number }} clubs
 *   `pending` counts clubs waiting for approval; imported clubs nobody has claimed are
 *   `unclaimed` and not counted as pending.
 * @property {{ total: number, confirmed: number, siteAdmins: number, disabled: number, oldSiteWaiting: number }} accounts
 * @property {{ events: number, backupBytes: number, photoBytes: number, photoBackupBytes: number }} data
 */

/** @param {import('../sqlite.js').Db} db */
export function siteOverviewRepo(db) {
  /** @param {string} sql @param {...any} params */
  const n = (sql, ...params) => Number(/** @type {any} */ (db.prepare(sql).get(...params)).n);
  return {
    /** @returns {SiteOverview} */
    get() {
      return {
        todo: {
          approvals: n(
            `SELECT COUNT(*) AS n FROM club_approvals a JOIN clubs c ON c.id = a.club_id
             WHERE a.decided_at IS NULL AND c.status = 'pending'`,
          ),
          photoReports: n(
            `SELECT COUNT(*) AS n FROM photo_reports r JOIN clubs c ON c.id = r.club_id
             WHERE r.closed_at IS NULL AND c.status = 'active'`,
          ),
          // An active club nobody can run: its Admins left, were removed, or are disabled.
          clubsWithoutAdmin: db
            .prepare(
              `SELECT slug, name FROM clubs c WHERE status = 'active' AND NOT EXISTS (
                 SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
                 WHERE m.club_id = c.id AND m.role = 'admin' AND u.disabled = 0)
               ORDER BY name`,
            )
            .all()
            .map((row) => ({ slug: String(row.slug), name: String(row.name) })),
          unclaimedOldBackups: n('SELECT COUNT(*) AS n FROM old_backups WHERE claimed_at IS NULL'),
        },
        clubs: {
          active: n(`SELECT COUNT(*) AS n FROM clubs WHERE status = 'active'`),
          pending: n(`SELECT COUNT(*) AS n FROM clubs WHERE status = 'pending' AND unclaimed = 0`),
          unclaimed: n(
            `SELECT COUNT(*) AS n FROM clubs WHERE status = 'pending' AND unclaimed = 1`,
          ),
          suspended: n(`SELECT COUNT(*) AS n FROM clubs WHERE status = 'suspended'`),
        },
        accounts: {
          total: n('SELECT COUNT(*) AS n FROM users'),
          confirmed: n('SELECT COUNT(*) AS n FROM users WHERE email_verified_at IS NOT NULL'),
          siteAdmins: n(
            `SELECT COUNT(*) AS n FROM users WHERE is_site_admin = 1 AND disabled = 0
               AND email_verified_at IS NOT NULL`,
          ),
          disabled: n('SELECT COUNT(*) AS n FROM users WHERE disabled = 1'),
          oldSiteWaiting: n(
            `SELECT COUNT(*) AS n FROM users WHERE legacy_id IS NOT NULL
               AND email_verified_at IS NULL`,
          ),
        },
        data: {
          events: n('SELECT COUNT(*) AS n FROM events WHERE removed_at IS NULL'),
          backupBytes: n('SELECT COALESCE(SUM(size), 0) AS n FROM backups'),
          photoBytes: n('SELECT COALESCE(SUM(bytes), 0) AS n FROM photo_blobs'),
          photoBackupBytes: n('SELECT COALESCE(SUM(bytes), 0) AS n FROM photo_backups'),
        },
      };
    },
  };
}
