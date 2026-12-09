// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An event's sync state and the event-level fields RM sends.
 * @typedef {object} EventRecord
 * @property {number} id
 * @property {number} clubId
 * @property {string} liveId
 * @property {string} pathId
 * @property {string} epoch
 * @property {number} maxMark
 * @property {number} eventMark
 * @property {number | null} removedAt
 * @property {string} name
 * @property {string} date
 * @property {boolean} hidden
 */

const COLUMNS = `id, club_id, live_id, path_id, epoch, max_mark, event_mark, removed_at, name, date,
  hidden`;

/** @param {Record<string, any>} row @returns {EventRecord} */
function toEvent(row) {
  return {
    id: Number(row.id),
    clubId: Number(row.club_id),
    liveId: String(row.live_id),
    pathId: String(row.path_id),
    epoch: String(row.epoch),
    maxMark: Number(row.max_mark),
    eventMark: Number(row.event_mark),
    removedAt: row.removed_at == null ? null : Number(row.removed_at),
    name: String(row.name),
    date: String(row.date),
    hidden: row.hidden === 1,
  };
}

/**
 * Event-level data, as checked by the ingest schema.
 * @typedef {object} EventFields
 * @property {string} name
 * @property {string} date
 * @property {string} seasonName
 * @property {number} eventNumber
 * @property {string} locationName
 * @property {number} conePenaltyMs
 * @property {number} maxRunsPerDriver
 * @property {number} sessions
 * @property {number} currentSession
 * @property {{ id: number, name: string, color: string, label: string }[]} runGroups
 */

/** @param {import('../sqlite.js').Db} db */
export function eventsRepo(db) {
  return {
    /** @param {number} clubId @param {string} liveId @returns {EventRecord | null} */
    get(clubId, liveId) {
      const row = db
        .prepare(`SELECT ${COLUMNS} FROM events WHERE club_id = ? AND live_id = ?`)
        .get(clubId, liveId);
      return row ? toEvent(row) : null;
    },

    /** @param {number} id @returns {number} */
    eventMark(id) {
      return Number(
        db.prepare('SELECT event_mark FROM events WHERE id = ?').get(id)?.event_mark ?? 0,
      );
    },

    /** @param {number} id @returns {number | null} */
    removedAt(id) {
      const value = db.prepare('SELECT removed_at FROM events WHERE id = ?').get(id)?.removed_at;
      return value == null ? null : Number(value);
    },

    /** @param {number} clubId @param {string} pathId */
    pathIdTaken(clubId, pathId) {
      return (
        db.prepare('SELECT 1 FROM events WHERE club_id = ? AND path_id = ?').get(clubId, pathId) !==
        undefined
      );
    },

    /**
     * @param {{ clubId: number, liveId: string, pathId: string, epoch: string }} e
     * @returns {EventRecord}
     */
    insert({ clubId, liveId, pathId, epoch }) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO events (club_id, live_id, path_id, epoch, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(clubId, liveId, pathId, epoch, now, now);
      return /** @type {EventRecord} */ (this.get(clubId, liveId));
    },

    /**
     * Start the event over from a new epoch: its rows and marks go.
     * @param {number} id
     * @param {string} epoch
     */
    restart(id, epoch) {
      db.prepare('DELETE FROM event_rows WHERE event_id = ?').run(id);
      db.prepare(
        `UPDATE events SET epoch = ?, max_mark = 0, event_mark = 0, snapshot_mark = 0,
           removed_at = NULL,
           updated_at = ? WHERE id = ?`,
      ).run(epoch, db.clock(), id);
    },

    /**
     * @param {number} id
     * @param {EventFields} f
     * @param {number} mark
     */
    setFields(id, f, mark) {
      db.prepare(
        `UPDATE events SET name = ?, date = ?, season_name = ?, event_number = ?,
           location_name = ?, cone_penalty_ms = ?, max_runs_per_driver = ?, sessions = ?,
           current_session = ?, run_groups = ?, event_mark = ?, updated_at = ? WHERE id = ?`,
      ).run(
        f.name,
        f.date,
        f.seasonName,
        f.eventNumber,
        f.locationName,
        f.conePenaltyMs,
        f.maxRunsPerDriver,
        f.sessions,
        f.currentSession,
        JSON.stringify(f.runGroups),
        mark,
        db.clock(),
        id,
      );
    },

    /** @param {number} id @param {number | null} removedAt @param {number} eventMark */
    setRemoved(id, removedAt, eventMark) {
      db.prepare(
        'UPDATE events SET removed_at = ?, event_mark = ?, updated_at = ? WHERE id = ?',
      ).run(removedAt, eventMark, db.clock(), id);
    },

    /** @param {number} id @returns {number} */
    snapshotMark(id) {
      return Number(
        db.prepare('SELECT snapshot_mark FROM events WHERE id = ?').get(id)?.snapshot_mark ?? 0,
      );
    },

    /** @param {number} id @param {number} mark */
    setSnapshotMark(id, mark) {
      db.prepare('UPDATE events SET snapshot_mark = ? WHERE id = ?').run(mark, id);
    },

    /** @param {number} id @param {number} mark */
    raiseMaxMark(id, mark) {
      db.prepare('UPDATE events SET max_mark = MAX(max_mark, ?) WHERE id = ?').run(mark, id);
    },
  };
}

/**
 * @typedef {object} EventRow
 * @property {'participant' | 'run' | 'stats'} kind
 * @property {number} rowId
 * @property {number} mark
 * @property {Record<string, unknown> | null} data Null when removed.
 */

/** @param {import('../sqlite.js').Db} db */
export function eventRowsRepo(db) {
  return {
    /** @param {number} eventId @param {string} kind @param {number} rowId @returns {number | null} */
    mark(eventId, kind, rowId) {
      const row = db
        .prepare('SELECT mark FROM event_rows WHERE event_id = ? AND kind = ? AND row_id = ?')
        .get(eventId, kind, rowId);
      return row ? Number(row.mark) : null;
    },

    /**
     * @param {number} eventId
     * @param {string} kind
     * @param {number} rowId
     * @param {number} mark
     * @param {Record<string, unknown> | null} data
     */
    put(eventId, kind, rowId, mark, data) {
      db.prepare(
        `INSERT INTO event_rows (event_id, kind, row_id, mark, data) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (event_id, kind, row_id) DO UPDATE SET mark = excluded.mark,
           data = excluded.data`,
      ).run(eventId, kind, rowId, mark, data == null ? null : JSON.stringify(data));
    },

    /**
     * Mark every row of the event removed at `mark` (before a whole-event send sets its rows).
     * @param {number} eventId
     * @param {number} mark
     */
    removeAll(eventId, mark) {
      db.prepare('UPDATE event_rows SET mark = ?, data = NULL WHERE event_id = ?').run(
        mark,
        eventId,
      );
    },

    /**
     * The event's live rows (not removed).
     * @param {number} eventId
     * @returns {EventRow[]}
     */
    list(eventId) {
      return db
        .prepare(
          `SELECT kind, row_id, mark, data FROM event_rows WHERE event_id = ? AND data IS NOT NULL
           ORDER BY kind, row_id`,
        )
        .all(eventId)
        .map((row) => ({
          kind: /** @type {EventRow['kind']} */ (String(row.kind)),
          rowId: Number(row.row_id),
          mark: Number(row.mark),
          data: JSON.parse(String(row.data)),
        }));
    },
  };
}
