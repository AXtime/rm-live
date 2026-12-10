// SPDX-License-Identifier: AGPL-3.0-only

/**
 * @typedef {'waiting' | 'review' | 'linked' | 'delivered' | 'cancelled'} LinkStatus
 *
 * A pairing an RM install started (L12).
 * @typedef {object} RmLink
 * @property {number} id
 * @property {{ clubName?: string, shortName?: string, contactName?: string, contactEmail?: string }} prefill
 * @property {string} installId
 * @property {string} installName
 * @property {string} rmVersion
 * @property {{ hash: string, prefix: string } | null} rm2Key The old RM 2.3 cloud key RM sent, hashed.
 * @property {number | null} clubId
 * @property {number | null} approvedBy
 * @property {LinkStatus} status
 * @property {number} createdAt
 * @property {number} expiresAt
 * @property {number | null} lastPollAt
 *
 * A computer a club connected.
 * @typedef {object} RmInstall
 * @property {number} id
 * @property {string} installId
 * @property {string} name
 * @property {string} rmVersion
 * @property {number} connectedAt
 * @property {number | null} lastSeenAt
 */

const LINK_COLUMNS = `id, prefill, install_id, install_name, rm_version, rm2_key_hash, rm2_key_prefix, club_id, approved_by,
  status, created_at, expires_at, last_poll_at`;

/** @param {Record<string, any>} row @returns {RmLink} */
function toLink(row) {
  return {
    id: Number(row.id),
    prefill: JSON.parse(String(row.prefill)),
    installId: String(row.install_id),
    installName: String(row.install_name),
    rmVersion: String(row.rm_version),
    rm2Key:
      row.rm2_key_hash == null
        ? null
        : { hash: String(row.rm2_key_hash), prefix: String(row.rm2_key_prefix) },
    clubId: row.club_id == null ? null : Number(row.club_id),
    approvedBy: row.approved_by == null ? null : Number(row.approved_by),
    status: /** @type {LinkStatus} */ (String(row.status)),
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    lastPollAt: row.last_poll_at == null ? null : Number(row.last_poll_at),
  };
}

/** @param {Record<string, any>} row @returns {RmInstall} */
function toInstall(row) {
  return {
    id: Number(row.id),
    installId: String(row.install_id),
    name: String(row.name),
    rmVersion: String(row.rm_version),
    connectedAt: Number(row.connected_at),
    lastSeenAt: row.last_seen_at == null ? null : Number(row.last_seen_at),
  };
}

/**
 * Pairings, connect codes and connected computers (L12).
 * @param {import('../sqlite.js').Db} db
 */
export function linksRepo(db) {
  return {
    /**
     * @param {{ codeHash: string, pollHash: string, prefill: RmLink['prefill'], installId: string, installName: string, rmVersion: string, rm2Key?: { hash: string, prefix: string } | null, expiresAt: number }} l
     * @returns {RmLink}
     */
    insert(l) {
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO rm_links (code_hash, poll_hash, prefill, install_id, install_name,
             rm_version, rm2_key_hash, rm2_key_prefix, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          l.codeHash,
          l.pollHash,
          JSON.stringify(l.prefill),
          l.installId,
          l.installName,
          l.rmVersion,
          l.rm2Key?.hash ?? null,
          l.rm2Key?.prefix ?? null,
          db.clock(),
          l.expiresAt,
        );
      return /** @type {RmLink} */ (this.byId(Number(lastInsertRowid)));
    },

    /** @param {number} id @returns {RmLink | null} */
    byId(id) {
      const row = db.prepare(`SELECT ${LINK_COLUMNS} FROM rm_links WHERE id = ?`).get(id);
      return row ? toLink(row) : null;
    },

    /** @param {string} codeHash @returns {RmLink | null} */
    byCode(codeHash) {
      const row = db
        .prepare(`SELECT ${LINK_COLUMNS} FROM rm_links WHERE code_hash = ?`)
        .get(codeHash);
      return row ? toLink(row) : null;
    },

    /** @param {string} pollHash @returns {RmLink | null} */
    byPollSecret(pollHash) {
      const row = db
        .prepare(`SELECT ${LINK_COLUMNS} FROM rm_links WHERE poll_hash = ?`)
        .get(pollHash);
      return row ? toLink(row) : null;
    },

    /** @param {number} id @param {number} at */
    polled(id, at) {
      db.prepare('UPDATE rm_links SET last_poll_at = ? WHERE id = ?').run(at, id);
    },

    /**
     * An Admin chose the club. `status` is `linked`, or `review` while the club waits for the
     * site admin (then the pairing lasts until `expiresAt`).
     * @param {number} id @param {{ clubId: number, approvedBy: number, status: 'linked' | 'review', expiresAt: number }} a
     */
    approve(id, a) {
      db.prepare(
        `UPDATE rm_links SET club_id = ?, approved_by = ?, status = ?, expires_at = ?,
           last_poll_at = NULL
         WHERE id = ? AND status = 'waiting'`,
      ).run(a.clubId, a.approvedBy, a.status, a.expiresAt, id);
    },

    /**
     * A pairing that ended (key delivered, or cancelled) keeps nothing RM sent to prefill forms.
     * @param {number} id @param {LinkStatus} status
     */
    setStatus(id, status) {
      const ended = status === 'delivered' || status === 'cancelled';
      db.prepare(
        `UPDATE rm_links SET status = ?, prefill = CASE WHEN ? THEN '{}' ELSE prefill END
         WHERE id = ?`,
      ).run(status, ended ? 1 : 0, id);
    },

    /**
     * @param {{ codeHash: string, clubId: number, createdBy: number, expiresAt: number }} c
     */
    insertCode(c) {
      db.prepare(
        `INSERT INTO link_codes (code_hash, club_id, created_by, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(c.codeHash, c.clubId, c.createdBy, db.clock(), c.expiresAt);
    },

    /**
     * A connect code that can still be used.
     * @param {string} codeHash
     * @returns {{ id: number, clubId: number, createdBy: number | null, expired: boolean } | null}
     */
    unusedCode(codeHash) {
      const row = db
        .prepare(
          `SELECT id, club_id, created_by, expires_at FROM link_codes
           WHERE code_hash = ? AND used_at IS NULL`,
        )
        .get(codeHash);
      return row
        ? {
            id: Number(row.id),
            clubId: Number(row.club_id),
            createdBy: row.created_by == null ? null : Number(row.created_by),
            expired: Number(row.expires_at) <= db.clock(),
          }
        : null;
    },

    /** @param {number} id @returns {boolean} Whether this call used it. */
    useCode(id) {
      return (
        Number(
          db
            .prepare('UPDATE link_codes SET used_at = ? WHERE id = ? AND used_at IS NULL')
            .run(db.clock(), id).changes,
        ) === 1
      );
    },

    /**
     * Add the computer to the club's list, or update its name and version.
     * @param {{ clubId: number, installId: string, name: string, rmVersion: string }} i
     */
    connectInstall(i) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO rm_installs (club_id, install_id, name, rm_version, connected_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (club_id, install_id) DO UPDATE SET name = excluded.name,
           rm_version = excluded.rm_version, connected_at = excluded.connected_at,
           last_seen_at = excluded.last_seen_at`,
      ).run(i.clubId, i.installId, i.name, i.rmVersion, now, now);
    },

    /**
     * Note that the club's computer sent something; its name, if it's on the list.
     * @param {number} clubId @param {string} installId
     * @returns {string | null}
     */
    seenInstall(clubId, installId) {
      db.prepare(
        'UPDATE rm_installs SET last_seen_at = ? WHERE club_id = ? AND install_id = ?',
      ).run(db.clock(), clubId, installId);
      const row = db
        .prepare('SELECT name FROM rm_installs WHERE club_id = ? AND install_id = ?')
        .get(clubId, installId);
      return row ? String(row.name) : null;
    },

    /** @param {number} clubId @returns {RmInstall[]} */
    installs(clubId) {
      return db
        .prepare(
          `SELECT id, install_id, name, rm_version, connected_at, last_seen_at FROM rm_installs
           WHERE club_id = ? ORDER BY name, id`,
        )
        .all(clubId)
        .map(toInstall);
    },

    /**
     * Take a computer off the club's list (by its list id, or by RM's install id).
     * @param {number} clubId @param {{ id?: number, installId?: string }} which
     * @returns {RmInstall | null} What was removed.
     */
    removeInstall(clubId, { id, installId }) {
      const row = db
        .prepare(
          `SELECT id, install_id, name, rm_version, connected_at, last_seen_at FROM rm_installs
           WHERE club_id = ? AND (id = ? OR install_id = ?)`,
        )
        .get(clubId, id ?? -1, installId ?? '');
      if (!row) return null;
      db.prepare('DELETE FROM rm_installs WHERE id = ?').run(row.id);
      return toInstall(row);
    },

    /**
     * The club's key was replaced: connect codes not used yet stop working, and pairings that
     * were approved but whose key wasn't collected are cancelled, so nothing approved before the
     * new key can collect it.
     * @param {number} clubId
     */
    revokeGrants(clubId) {
      const now = db.clock();
      db.prepare(
        'UPDATE link_codes SET expires_at = ? WHERE club_id = ? AND used_at IS NULL AND expires_at > ?',
      ).run(now, clubId, now);
      db.prepare(
        `UPDATE rm_links SET status = 'cancelled', prefill = '{}'
         WHERE club_id = ? AND status IN ('linked', 'review')`,
      ).run(clubId);
    },

    /**
     * Drop pairings and connect codes that ended more than a day ago, and what RM sent to
     * prefill forms as soon as a pairing expires.
     * @param {number} now
     */
    purge(now) {
      const day = 24 * 60 * 60 * 1000;
      db.prepare(
        `UPDATE rm_links SET prefill = '{}' WHERE expires_at <= ? AND prefill != '{}'`,
      ).run(now);
      db.prepare('DELETE FROM rm_links WHERE expires_at < ?').run(now - day);
      db.prepare('DELETE FROM link_codes WHERE expires_at < ?').run(now - day);
    },
  };
}
