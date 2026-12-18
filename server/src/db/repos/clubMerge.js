// SPDX-License-Identifier: AGPL-3.0-only

const RANK = { member: 0, manager: 1, admin: 2 };

/**
 * Fold one club into another (site admin, L9): for a club that was registered twice. Run it
 * inside a transaction. Where both clubs have the same thing (an event at the same address, a
 * report for the same RM event, a backup with the same file name, a photo file with the same
 * fingerprint) the club kept wins and the other's copy is dropped. Photos hidden on live by
 * either club stay hidden. People keep the higher of their two roles, except that the Admins of a
 * club still waiting to be claimed from the old site (L11) wait to rejoin a live club instead of
 * joining it: its own Admins decide who else runs it. Keys move only where the
 * club kept has no live key of that kind. The club merged away is then deleted and its address
 * reserved, so nobody registers it again by mistake.
 *
 * @param {import('../sqlite.js').Db} db
 * @param {number} fromId The club merged away.
 * @param {number} intoId The club kept.
 * @returns {{ people: number, events: number, reports: number, backups: number, dropped: number, dropFiles: string[] }}
 *   Counts moved, how many duplicates were dropped, and the storage keys of dropped files (remove
 *   them after the transaction commits).
 */
export function mergeClubs(db, fromId, intoId) {
  const count = (/** @type {string} */ sql) =>
    Number(/** @type {any} */ (db.prepare(sql).get(fromId)).n);
  const now = db.clock();

  // People.
  const unclaimed = (/** @type {number} */ id) =>
    db.prepare('SELECT 1 FROM clubs WHERE id = ? AND unclaimed = 1').get(id) !== undefined;
  const holdPeople = unclaimed(fromId) && !unclaimed(intoId);
  const members = db
    .prepare('SELECT user_id, role FROM memberships WHERE club_id = ?')
    .all(fromId)
    .map((r) => ({
      userId: Number(r.user_id),
      role: /** @type {keyof typeof RANK} */ (String(r.role)),
    }));
  for (const m of members) {
    const row = db
      .prepare('SELECT role FROM memberships WHERE club_id = ? AND user_id = ?')
      .get(intoId, m.userId);
    const have = row ? /** @type {keyof typeof RANK} */ (String(row.role)) : null;
    if (holdPeople) {
      if (!have) {
        db.prepare(
          `INSERT OR IGNORE INTO club_rejoins (club_id, user_id, role, created_at)
           VALUES (?, ?, ?, ?)`,
        ).run(intoId, m.userId, m.role, now);
      }
      continue;
    }
    if (have && RANK[have] >= RANK[m.role]) continue;
    db.prepare(
      `INSERT INTO memberships (club_id, user_id, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (club_id, user_id) DO UPDATE SET role = excluded.role, updated_at = excluded.updated_at`,
    ).run(intoId, m.userId, m.role, now, now);
  }

  // Requests to rejoin the merged club, answered or not, move to the club kept, unless the person
  // is part of it.
  db.prepare(
    `INSERT OR IGNORE INTO club_rejoins (club_id, user_id, role, created_at, asked_at,
       answered_at, answer)
     SELECT ?, user_id, role, created_at, asked_at, answered_at, answer FROM club_rejoins r
     WHERE r.club_id = ?
       AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.club_id = ? AND m.user_id = r.user_id)`,
  ).run(intoId, fromId, intoId);

  const move = (/** @type {string} */ table) =>
    Number(
      db.prepare(`UPDATE ${table} SET club_id = ? WHERE club_id = ?`).run(intoId, fromId).changes,
    );

  // Duplicates: the club kept wins.
  const dupEvents = `FROM events f WHERE f.club_id = ? AND EXISTS (SELECT 1 FROM events i
    WHERE i.club_id = ${Number(intoId)} AND (i.path_id = f.path_id OR i.live_id = f.live_id))`;
  const dupReports = `FROM reports f WHERE f.club_id = ? AND EXISTS (SELECT 1 FROM reports i
    WHERE i.club_id = ${Number(intoId)} AND i.rm_event_id = f.rm_event_id)`;
  const dupBackups = `FROM backups f WHERE f.club_id = ? AND EXISTS (SELECT 1 FROM backups i
    WHERE i.club_id = ${Number(intoId)} AND i.file_name = f.file_name)`;
  // Photo files (L18) both clubs hold: the club kept keeps its copy.
  const dupBlobs = `FROM photo_blobs f WHERE f.club_id = ? AND EXISTS (SELECT 1 FROM photo_blobs i
    WHERE i.club_id = ${Number(intoId)} AND i.sha256 = f.sha256)`;
  const dropFiles = [
    ...db.prepare(`SELECT storage_key ${dupReports}`).all(fromId),
    ...db.prepare(`SELECT storage_key ${dupBackups}`).all(fromId),
    ...db.prepare(`SELECT storage_key ${dupBlobs}`).all(fromId),
  ].map((r) => String(r.storage_key));
  db.prepare(
    `DELETE FROM photo_blobs WHERE club_id = ? AND sha256 IN
       (SELECT sha256 FROM photo_blobs WHERE club_id = ?)`,
  ).run(fromId, intoId);
  move('photo_blobs');
  // Photo backups (L21) both clubs hold: the club kept keeps its copy.
  const dupPhotoBackups = `FROM photo_backups f WHERE f.club_id = ? AND EXISTS (SELECT 1 FROM
    photo_backups i WHERE i.club_id = ? AND i.sha256 = f.sha256)`;
  dropFiles.push(
    ...db
      .prepare(`SELECT storage_key ${dupPhotoBackups}`)
      .all(fromId, intoId)
      .map((r) => String(r.storage_key)),
  );
  db.prepare(
    `DELETE FROM photo_backups WHERE club_id = ? AND sha256 IN
       (SELECT sha256 FROM photo_backups WHERE club_id = ?)`,
  ).run(fromId, intoId);
  move('photo_backups');
  db.prepare(
    `INSERT INTO photo_hides (club_id, sha256, hidden_at, files_removed)
     SELECT ?, sha256, hidden_at, files_removed FROM photo_hides WHERE club_id = ?
     ON CONFLICT (club_id, sha256) DO UPDATE
       SET files_removed = MAX(files_removed, excluded.files_removed)`,
  ).run(intoId, fromId);
  const dropped =
    count(`SELECT COUNT(*) AS n ${dupEvents}`) +
    count(`SELECT COUNT(*) AS n ${dupReports}`) +
    count(`SELECT COUNT(*) AS n ${dupBackups}`);
  db.prepare(`DELETE FROM events WHERE id IN (SELECT f.id ${dupEvents})`).run(fromId);
  db.prepare(`DELETE FROM reports WHERE id IN (SELECT f.id ${dupReports})`).run(fromId);
  db.prepare(`DELETE FROM backups WHERE id IN (SELECT f.id ${dupBackups})`).run(fromId);

  const events = move('events');
  // Photo reports (L20) follow their events; those of events dropped above went with them.
  move('photo_reports');
  const reports = move('reports');
  const backups = move('backups');

  // Season standings (L14), including removal marks: the club kept keeps its own for a year both
  // have, and gets the other's for the rest.
  db.prepare(
    `DELETE FROM season_standings WHERE club_id = ? AND year IN
       (SELECT year FROM season_standings WHERE club_id = ?)`,
  ).run(fromId, intoId);
  move('season_standings');

  // Keys of a kind the club kept doesn't have. The computers using the RM 3 key (L12) follow it;
  // when the club kept has its own, they can't connect to it, so they go with the merged club.
  const intoHasRm3 =
    db
      .prepare(`SELECT 1 FROM club_keys WHERE club_id = ? AND kind = 'rm3' AND revoked_at IS NULL`)
      .get(intoId) !== undefined;
  if (!intoHasRm3) {
    db.prepare(
      `INSERT OR IGNORE INTO rm_installs
         (club_id, install_id, name, rm_version, connected_at, last_seen_at)
       SELECT ?, install_id, name, rm_version, connected_at, last_seen_at
       FROM rm_installs WHERE club_id = ?`,
    ).run(intoId, fromId);
  }
  db.prepare(
    `UPDATE club_keys SET club_id = ? WHERE club_id = ? AND revoked_at IS NULL AND kind NOT IN
       (SELECT kind FROM club_keys WHERE club_id = ? AND revoked_at IS NULL)`,
  ).run(intoId, fromId, intoId);

  // Timer captures (L33) follow the club, and a club stopped from sending them stays stopped:
  // its key may have just moved to the club kept.
  move('captures');
  db.prepare(
    `INSERT OR IGNORE INTO capture_blocks (club_id, blocked_at, blocked_by)
     SELECT ?, blocked_at, blocked_by FROM capture_blocks WHERE club_id = ?`,
  ).run(intoId, fromId);

  // History and claims follow the club; the address stays taken.
  move('audit_log');
  db.prepare('UPDATE old_backups SET claimed_club_id = ? WHERE claimed_club_id = ?').run(
    intoId,
    fromId,
  );
  move('club_slug_history');
  // The old site's ids (L11), so old links still find the club.
  move('club_legacy_ids');
  const slug = String(
    /** @type {any} */ (db.prepare('SELECT slug FROM clubs WHERE id = ?').get(fromId)).slug,
  );
  db.prepare('DELETE FROM clubs WHERE id = ?').run(fromId);
  db.prepare('INSERT INTO club_slug_history (slug, club_id, released_at) VALUES (?, ?, ?)').run(
    slug,
    intoId,
    now,
  );

  return { people: members.length, events, reports, backups, dropped, dropFiles };
}

/**
 * The storage keys of every file a club has (reports, backups and photo files, whose `p/…` keys
 * are in the photo storage), so they can be removed when the club is deleted.
 * @param {import('../sqlite.js').Db} db
 * @param {number} clubId
 * @returns {string[]}
 */
export function clubFiles(db, clubId) {
  const keys = [
    ...db.prepare('SELECT storage_key FROM reports WHERE club_id = ?').all(clubId),
    ...db.prepare('SELECT storage_key FROM backups WHERE club_id = ?').all(clubId),
    // Photo backups (L21), in the private storage.
    ...db.prepare('SELECT storage_key FROM photo_backups WHERE club_id = ?').all(clubId),
    // Old backups it claimed whose file name it already had: they are on no backup row.
    ...db.prepare('SELECT storage_key FROM old_backups WHERE claimed_club_id = ?').all(clubId),
    // Photo files (L18), in the photo bucket (their keys start with `p/`).
    ...db.prepare('SELECT storage_key FROM photo_blobs WHERE club_id = ?').all(clubId),
  ].map((r) => String(r.storage_key));
  return [...new Set(keys)];
}

/**
 * Forget the old site's backups a club claimed, when the club is deleted with its files.
 * @param {import('../sqlite.js').Db} db
 * @param {number} clubId
 */
export function forgetClaimedOldBackups(db, clubId) {
  db.prepare('DELETE FROM old_backups WHERE claimed_club_id = ?').run(clubId);
}
