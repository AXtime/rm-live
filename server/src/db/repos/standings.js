// SPDX-License-Identifier: AGPL-3.0-only

/**
 * One club's season standings as RM sent them (L14).
 * @typedef {object} SeasonStandings
 * @property {number} clubId
 * @property {number} year
 * @property {string} name
 * @property {string} epoch
 * @property {number} seq
 * @property {import('../../api/schemas/standings.js').StandingsData | null} data Null once removed.
 * @property {number} updatedAt
 */

const COLUMNS = 'club_id, year, name, epoch, seq, data, updated_at';

/** @param {Record<string, any>} row @returns {SeasonStandings} */
function toStandings(row) {
  return {
    clubId: Number(row.club_id),
    year: Number(row.year),
    name: String(row.name),
    epoch: String(row.epoch),
    seq: Number(row.seq),
    data: row.data === null ? null : JSON.parse(String(row.data)),
    updatedAt: Number(row.updated_at),
  };
}

/** @param {import('../sqlite.js').Db} db */
export function standingsRepo(db) {
  return {
    /** @param {number} clubId @param {number} year @returns {SeasonStandings | null} */
    get(clubId, year) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM season_standings WHERE club_id = ? AND year = ?`)
        .get(clubId, year);
      return row ? toStandings(row) : null;
    },

    /**
     * The club's seasons that have standings, newest first.
     * @param {number} clubId
     * @returns {{ year: number, name: string, updatedAt: number }[]}
     */
    list(clubId) {
      return db
        .prepare(
          `SELECT year, name, updated_at FROM season_standings
           WHERE club_id = ? AND data IS NOT NULL ORDER BY year DESC`,
        )
        .all(clubId)
        .map((r) => ({
          year: Number(r.year),
          name: String(r.name),
          updatedAt: Number(r.updated_at),
        }));
    },

    /**
     * Store a season's standings, or mark it removed (`data` null), replacing what was there.
     * @param {{ clubId: number, year: number, name: string, epoch: string, seq: number,
     *   data: import('../../api/schemas/standings.js').StandingsData | null }} s
     */
    put(s) {
      db.prepare(
        `INSERT INTO season_standings (club_id, year, name, epoch, seq, data, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (club_id, year) DO UPDATE SET name = excluded.name, epoch = excluded.epoch,
           seq = excluded.seq, data = excluded.data, updated_at = excluded.updated_at`,
      ).run(
        s.clubId,
        s.year,
        s.name,
        s.epoch,
        s.seq,
        s.data === null ? null : JSON.stringify(s.data),
        db.clock(),
      );
    },
  };
}
