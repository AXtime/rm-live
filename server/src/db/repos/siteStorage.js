// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the site admin's Storage tab shows (L26), all from the database (not by listing buckets),
 * so it is quick.
 * @param {import('../sqlite.js').Db} db
 */
export function siteStorageRepo(db) {
  return {
    /**
     * Space each club uses, biggest first, with clubs that use none left out.
     * @returns {{ slug: string, name: string, status: string, unclaimed: boolean, backups: number,
     *   backupBytes: number, photoBytes: number, photoBackupBytes: number }[]}
     */
    perClub() {
      return db
        .prepare(
          `SELECT c.slug, c.name, c.status, c.unclaimed,
             (SELECT COUNT(*) FROM backups b WHERE b.club_id = c.id) AS backups,
             (SELECT COALESCE(SUM(size), 0) FROM backups b WHERE b.club_id = c.id) AS backup_bytes,
             (SELECT COALESCE(SUM(bytes), 0) FROM photo_blobs p WHERE p.club_id = c.id) AS photo_bytes,
             (SELECT COALESCE(SUM(bytes), 0) FROM photo_backups p WHERE p.club_id = c.id)
               AS photo_backup_bytes
           FROM clubs c`,
        )
        .all()
        .map((row) => ({
          slug: String(row.slug),
          name: String(row.name),
          status: String(row.status),
          unclaimed: row.unclaimed === 1,
          backups: Number(row.backups),
          backupBytes: Number(row.backup_bytes),
          photoBytes: Number(row.photo_bytes),
          photoBackupBytes: Number(row.photo_backup_bytes),
        }))
        .filter((c) => c.backupBytes + c.photoBytes + c.photoBackupBytes > 0)
        .sort(
          (a, b) =>
            b.backupBytes +
            b.photoBytes +
            b.photoBackupBytes -
            (a.backupBytes + a.photoBytes + a.photoBackupBytes),
        );
    },

    /** @returns {{ count: number, oldestAt: number | null }} Files waiting to be removed. */
    removals() {
      const row = /** @type {any} */ (
        db.prepare('SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM file_removals').get()
      );
      return { count: Number(row.n), oldestAt: row.oldest == null ? null : Number(row.oldest) };
    },

    /**
     * Clubs with events from the old site, whether they show them, and how many events each
     * club has hidden itself (read only here; changes are on the club's page).
     * @returns {{ slug: string, name: string, unclaimed: boolean, oldResultsShown: boolean,
     *   importedEvents: number, hiddenEvents: number }[]}
     */
    visibility() {
      return db
        .prepare(
          `SELECT c.slug, c.name, c.unclaimed, c.old_results_shown,
             (SELECT COUNT(*) FROM events e WHERE e.club_id = c.id AND e.imported = 1
               AND e.removed_at IS NULL) AS imported,
             (SELECT COUNT(*) FROM events e WHERE e.club_id = c.id AND e.hidden = 1
               AND e.removed_at IS NULL) AS hidden
           FROM clubs c ORDER BY c.name`,
        )
        .all()
        .map((row) => ({
          slug: String(row.slug),
          name: String(row.name),
          unclaimed: row.unclaimed === 1,
          oldResultsShown: row.old_results_shown === 1,
          importedEvents: Number(row.imported),
          hiddenEvents: Number(row.hidden),
        }))
        .filter((c) => c.importedEvents > 0 || c.hiddenEvents > 0);
    },
  };
}
