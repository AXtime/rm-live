// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An event's sync state and the event-level fields RM sends.
 * @typedef {object} EventRecord
 * @property {number} id
 * @property {number} clubId
 * @property {'rm3' | 'rm2'} source Which RM sent it.
 * @property {string} liveId
 * @property {string} pathId
 * @property {string} epoch
 * @property {number} maxMark
 * @property {number} eventMark
 * @property {number | null} removedAt
 * @property {string} name
 * @property {string} date
 * @property {boolean} hidden
 * @property {boolean} resyncRequested A club asked RM to send it whole (L8).
 * @property {number} seq Update number (see ingest/apply.js).
 */

const COLUMNS = `id, club_id, source, live_id, path_id, epoch, max_mark, event_mark, removed_at,
  name, date, hidden, resync_requested, seq`;

/** @param {Record<string, any>} row @returns {EventRecord} */
function toEvent(row) {
  return {
    id: Number(row.id),
    clubId: Number(row.club_id),
    source: /** @type {'rm3' | 'rm2'} */ (String(row.source)),
    liveId: String(row.live_id),
    pathId: String(row.path_id),
    epoch: String(row.epoch),
    maxMark: Number(row.max_mark),
    eventMark: Number(row.event_mark),
    removedAt: row.removed_at == null ? null : Number(row.removed_at),
    name: String(row.name),
    date: String(row.date),
    hidden: row.hidden === 1,
    resyncRequested: row.resync_requested === 1,
    seq: Number(row.seq),
  };
}

/**
 * An event as the public sees it: no sync state.
 * @typedef {object} PublicEvent
 * @property {number} id Internal; never sent.
 * @property {string} pathId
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
 * @property {number | null} currentRunGroupId The run group on course now (A6).
 * @property {Announcement[]} announcements Newest first (A6).
 * @property {MultiDay | null} multiDay The multi-day event this is a day of (L22), as RM sent it.
 * @property {number} seq
 * @property {number} updatedAt
 */

/**
 * A message to everyone at the event, or to one run group (A6).
 * @typedef {object} Announcement
 * @property {number} id
 * @property {string} text
 * @property {number | null} runGroupId
 * @property {number} at When it was sent, by RM's clock.
 * @property {number} showUntil Pages show it as news until then.
 */

/**
 * A multi-day event as RM sends it with each day (sync-protocol "Multi-day events"): `days` in
 * order, `liveId` null for a day RM hasn't published.
 * @typedef {object} MultiDay
 * @property {string} name
 * @property {number} dayNumber
 * @property {'combined' | 'each_day'} pointsFrom
 * @property {'unranked' | 'after'} missingDay
 * @property {{ liveId: string | null, date: string, name: string }[]} days
 */

const PUBLIC_COLUMNS = `id, path_id, name, date, season_name, event_number, location_name,
  cone_penalty_ms, max_runs_per_driver, sessions, current_session, run_groups,
  current_run_group_id, announcements, multi_day, seq, updated_at`;

/** @param {Record<string, any>} row @returns {PublicEvent} */
function toPublicEvent(row) {
  return {
    id: Number(row.id),
    pathId: String(row.path_id),
    name: String(row.name),
    date: String(row.date),
    seasonName: String(row.season_name),
    eventNumber: Number(row.event_number),
    locationName: String(row.location_name),
    conePenaltyMs: Number(row.cone_penalty_ms),
    maxRunsPerDriver: Number(row.max_runs_per_driver),
    sessions: Number(row.sessions),
    currentSession: Number(row.current_session),
    runGroups: JSON.parse(String(row.run_groups)),
    currentRunGroupId: row.current_run_group_id == null ? null : Number(row.current_run_group_id),
    announcements: JSON.parse(String(row.announcements)),
    multiDay: row.multi_day == null ? null : JSON.parse(String(row.multi_day)),
    seq: Number(row.seq),
    updatedAt: Number(row.updated_at),
  };
}

/** Events the public may see: not removed by RM, not hidden by the club. */
/** Shown to the public: not taken down or hidden, and not from the old site unless the club
 * chose to show that (L11). The photos repo uses it too. */
export const VISIBLE = `removed_at IS NULL AND hidden = 0 AND (imported = 0 OR club_id IN
  (SELECT id FROM clubs WHERE old_results_shown = 1))`;

/**
 * The season an event is grouped under: RM's season name, else the year of its date, else
 * 'Other' (as the web app's `seasonOf`), never '' so each season can be asked for.
 */
const SEASON_KEY = `(CASE WHEN season_name <> '' THEN season_name
  WHEN date <> '' THEN substr(date, 1, 4) ELSE 'Other' END)`;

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
 * @property {number | null} [currentRunGroupId] Left out by RM 2.3 sends.
 * @property {Announcement[]} [announcements] Left out by RM 2.3 sends.
 * @property {MultiDay | null} [multiDay] Left out by RM 2.3 sends: not a day.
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

    /**
     * The multi-day event as stored (JSON), or null (L22).
     * @param {number} id
     * @returns {string | null}
     */
    multiDayJson(id) {
      const value = db.prepare('SELECT multi_day FROM events WHERE id = ?').get(id)?.multi_day;
      return value == null ? null : String(value);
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
     * @param {{ clubId: number, liveId: string, pathId: string, epoch: string, source?: 'rm3' | 'rm2' }} e
     * @returns {EventRecord}
     */
    insert({ clubId, liveId, pathId, epoch, source = 'rm3' }) {
      const now = db.clock();
      db.prepare(
        `INSERT INTO events (club_id, source, live_id, path_id, epoch, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(clubId, source, liveId, pathId, epoch, now, now);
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
           removed_at = NULL, resync_requested = 0,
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
           current_session = ?, run_groups = ?, current_run_group_id = ?, announcements = ?,
           multi_day = ?, event_mark = ?, updated_at = ?
         WHERE id = ?`,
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
        f.currentRunGroupId ?? null,
        JSON.stringify(f.announcements ?? []),
        f.multiDay ? JSON.stringify(f.multiDay) : null,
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

    /**
     * Count one more update of the event.
     * @param {number} id
     * @param {{ resultsChanged?: boolean }} [options] False when only its photos changed (L19):
     *   "updated" times stay those of the last results change.
     * @returns {number} The new update number.
     */
    bumpSeq(id, { resultsChanged = true } = {}) {
      const row = resultsChanged
        ? db
            .prepare('UPDATE events SET seq = seq + 1, updated_at = ? WHERE id = ? RETURNING seq')
            .get(db.clock(), id)
        : db.prepare('UPDATE events SET seq = seq + 1 WHERE id = ? RETURNING seq').get(id);
      return Number(row?.seq ?? 0);
    },

    /**
     * The club's visible events, newest first.
     * @param {number} clubId
     * @param {number} limit
     * @returns {PublicEvent[]}
     */
    listVisible(clubId, limit) {
      return db
        .prepare(
          `SELECT ${PUBLIC_COLUMNS} FROM events WHERE club_id = ? AND ${VISIBLE}
           ORDER BY date DESC, id DESC LIMIT ?`,
        )
        .all(clubId, limit)
        .map(toPublicEvent);
    },

    /**
     * The club's visible events of one season (by `SEASON_KEY`), newest first.
     * @param {number} clubId
     * @param {string} season
     * @param {number} limit
     * @returns {PublicEvent[]}
     */
    listVisibleInSeason(clubId, season, limit) {
      return db
        .prepare(
          `SELECT ${PUBLIC_COLUMNS} FROM events WHERE club_id = ? AND ${VISIBLE}
             AND ${SEASON_KEY} = ?
           ORDER BY date DESC, id DESC LIMIT ?`,
        )
        .all(clubId, season, limit)
        .map(toPublicEvent);
    },

    /**
     * The seasons of the club's visible events with how many each has, the season with the
     * latest event first: the club home's season switch, however many events the club has.
     * @param {number} clubId
     * @returns {{ season: string, events: number, firstDate: string, lastDate: string }[]}
     */
    visibleSeasons(clubId) {
      return db
        .prepare(
          `SELECT ${SEASON_KEY} AS season, COUNT(*) AS events, MIN(date) AS first_date,
             MAX(date) AS last_date
           FROM events WHERE club_id = ? AND ${VISIBLE}
           GROUP BY 1 ORDER BY last_date DESC, season DESC`,
        )
        .all(clubId)
        .map((r) => ({
          season: String(r.season),
          events: Number(r.events),
          firstDate: String(r.first_date),
          lastDate: String(r.last_date),
        }));
    },

    /**
     * The address of each of the club's visible events, by RM's liveId (L14: the season
     * standings link each event's column to its page).
     * @param {number} clubId
     * @returns {Map<string, string>}
     */
    visiblePathsByLiveId(clubId) {
      const rows = db
        .prepare(`SELECT live_id, path_id FROM events WHERE club_id = ? AND ${VISIBLE}`)
        .all(clubId);
      return new Map(rows.map((r) => [String(r.live_id).toLowerCase(), String(r.path_id)]));
    },

    /**
     * The club's visible events among some live ids (L22: the days of a multi-day event), by
     * live id. Days RM hasn't published, or the club hid, are left out.
     * @param {number} clubId
     * @param {readonly string[]} liveIds
     * @returns {Map<string, { id: number, pathId: string }>}
     */
    visibleByLiveIds(clubId, liveIds) {
      if (!liveIds.length) return new Map();
      const rows = db
        .prepare(
          `SELECT id, live_id, path_id FROM events WHERE club_id = ? AND ${VISIBLE}
             AND live_id IN (SELECT value FROM json_each(?))`,
        )
        .all(clubId, JSON.stringify(liveIds.map((id) => id.toLowerCase())));
      return new Map(
        rows.map((r) => [String(r.live_id), { id: Number(r.id), pathId: String(r.path_id) }]),
      );
    },

    /**
     * One visible event of the club, by its address.
     * @param {number} clubId
     * @param {string} pathId
     * @returns {PublicEvent | null}
     */
    getVisible(clubId, pathId) {
      const row = db
        .prepare(
          `SELECT ${PUBLIC_COLUMNS} FROM events WHERE club_id = ? AND path_id = ? AND ${VISIBLE}`,
        )
        .get(clubId, pathId);
      return row ? toPublicEvent(row) : null;
    },

    /**
     * The event's run groups.
     * @param {number} id
     * @returns {{ id: number, name: string, color: string, label: string }[]}
     */
    runGroups(id) {
      const row = db.prepare('SELECT run_groups FROM events WHERE id = ?').get(id);
      return row ? JSON.parse(String(row.run_groups)) : [];
    },

    /**
     * @param {number} id
     * @param {{ id: number, name: string, color: string, label: string }[]} groups
     */
    setRunGroups(id, groups) {
      db.prepare('UPDATE events SET run_groups = ? WHERE id = ?').run(JSON.stringify(groups), id);
    },

    /**
     * Visible events of active clubs dated between two days (YYYY-MM-DD, inclusive), with their
     * club, for the platform's "today" list.
     * @param {string} from
     * @param {string} to
     * @returns {(PublicEvent & { clubSlug: string, clubName: string, clubTimeZone: string })[]}
     */
    listBetween(from, to) {
      return db
        .prepare(
          `SELECT ${PUBLIC_COLUMNS.split(',')
            .map((c) => `e.${c.trim()}`)
            .join(', ')}, c.slug AS club_slug, c.name AS club_name, c.time_zone AS club_tz
           FROM events e JOIN clubs c ON c.id = e.club_id
           WHERE c.status = 'active' AND e.removed_at IS NULL AND e.hidden = 0
             AND (e.imported = 0 OR c.old_results_shown = 1) AND e.date BETWEEN ? AND ?
           ORDER BY c.name, e.id`,
        )
        .all(from, to)
        .map((row) => ({
          ...toPublicEvent(row),
          clubSlug: String(row.club_slug),
          clubName: String(row.club_name),
          clubTimeZone: String(row.club_tz),
        }));
    },

    /**
     * Every event of the club that RM hasn't taken down, hidden ones too, for its admin page.
     * @param {number} clubId
     * `shown` says whether the public sees it (VISIBLE: not hidden, and an old-site event only
     * once the club shows its old results), so Share (L37) is offered only for those.
     * @returns {{ pathId: string, name: string, date: string, source: 'rm3' | 'rm2', hidden: boolean, shown: boolean, resyncRequested: boolean, updatedAt: number }[]}
     */
    listForAdmin(clubId) {
      return db
        .prepare(
          `SELECT path_id, name, date, source, hidden, resync_requested, updated_at,
             (${VISIBLE}) AS shown FROM events
           WHERE club_id = ? AND removed_at IS NULL ORDER BY date DESC, id DESC`,
        )
        .all(clubId)
        .map((r) => ({
          pathId: String(r.path_id),
          name: String(r.name),
          date: String(r.date),
          source: r.source === 'rm2' ? 'rm2' : 'rm3',
          hidden: r.hidden === 1,
          shown: r.shown === 1,
          resyncRequested: r.resync_requested === 1,
          updatedAt: Number(r.updated_at),
        }));
    },

    /**
     * One of the club's events, by its address, whether hidden or not.
     * @param {number} clubId
     * @param {string} pathId
     * @returns {EventRecord | null}
     */
    byPath(clubId, pathId) {
      const row = db
        .prepare(
          `SELECT ${COLUMNS} FROM events WHERE club_id = ? AND path_id = ? AND removed_at IS NULL`,
        )
        .get(clubId, pathId);
      return row ? toEvent(row) : null;
    },

    /** @param {number} id @param {boolean} hidden */
    setHidden(id, hidden) {
      db.prepare('UPDATE events SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
    },

    /** @param {number} id @param {boolean} requested */
    setResync(id, requested) {
      db.prepare('UPDATE events SET resync_requested = ? WHERE id = ?').run(requested ? 1 : 0, id);
    },

    /**
     * Delete an event and its results.
     * @param {number} id
     */
    remove(id) {
      db.prepare('DELETE FROM events WHERE id = ?').run(id);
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

/**
 * @typedef {object} EventGlance
 * @property {number} entries
 * @property {{ firstName: string, lastName: string, carNumber: string, className: string,
 *   ms: number } | null} topTime
 * @property {{ firstName: string, lastName: string, carNumber: string, className: string,
 *   ms: number } | null} combinedTop On day 2 or later of a multi-day event (L22): who leads the
 *   combined results, and their combined time.
 */

/**
 * The combined leader's glance from their stored entry, or null.
 * @param {unknown} json
 * @returns {EventGlance['combinedTop']}
 */
function combinedTop(json) {
  if (json == null) return null;
  const d = JSON.parse(String(json));
  const ms = Number(d.combinedMs);
  if (!(ms > 0)) return null;
  return {
    firstName: String(d.firstName ?? ''),
    lastName: String(d.lastName ?? ''),
    carNumber: String(d.carNumber ?? ''),
    className: String(d.className ?? ''),
    ms,
  };
}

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
     * For the club home's event list: each event's number of entries and its top time of the
     * day (RM's `stats.ttod`) with that driver's results-sheet fields; `topTime` is null until RM
     * sends one.
     * @param {number[]} eventIds
     * @returns {Map<number, EventGlance>}
     */
    glances(eventIds) {
      /** @type {Map<number, EventGlance>} */
      const out = new Map();
      if (!eventIds.length) return out;
      const rows = db
        .prepare(
          `SELECT ids.value AS event_id,
             (SELECT COUNT(*) FROM event_rows p WHERE p.event_id = ids.value
                AND p.kind = 'participant' AND p.data IS NOT NULL) AS entries,
             json_extract(s.data, '$.ttod.ms') AS ttod_ms,
             json_extract(t.data, '$.firstName') AS first_name,
             json_extract(t.data, '$.lastName') AS last_name,
             json_extract(t.data, '$.carNumber') AS car_number,
             json_extract(t.data, '$.className') AS class_name,
             (SELECT c.data FROM event_rows c WHERE c.event_id = ids.value
                AND c.kind = 'participant' AND c.data IS NOT NULL
                AND json_extract(c.data, '$.rankCombinedOverall') = 1
              ORDER BY c.row_id LIMIT 1) AS combined_leader
           FROM json_each(?) ids
           LEFT JOIN event_rows s ON s.event_id = ids.value AND s.kind = 'stats'
             AND s.row_id = 0 AND s.data IS NOT NULL
           LEFT JOIN event_rows t ON t.event_id = ids.value AND t.kind = 'participant'
             AND t.row_id = json_extract(s.data, '$.ttod.participantId') AND t.data IS NOT NULL`,
        )
        .all(JSON.stringify(eventIds));
      for (const r of rows) {
        const ms = r.ttod_ms == null ? null : Number(r.ttod_ms);
        out.set(Number(r.event_id), {
          entries: Number(r.entries),
          topTime:
            ms != null && Number.isFinite(ms) && ms > 0 && r.first_name != null
              ? {
                  firstName: String(r.first_name ?? ''),
                  lastName: String(r.last_name ?? ''),
                  carNumber: String(r.car_number ?? ''),
                  className: String(r.class_name ?? ''),
                  ms,
                }
              : null,
          combinedTop: combinedTop(r.combined_leader),
        });
      }
      return out;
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

/**
 * Row ids for RM 2.3's own ids (MongoDB ids), per event.
 * @param {import('../sqlite.js').Db} db
 */
export function legacyIdsRepo(db) {
  return {
    /**
     * The row id for a legacy id, or null when the event hasn't seen it.
     * @param {number} eventId
     * @param {string} legacyId
     * @returns {number | null}
     */
    find(eventId, legacyId) {
      const row = db
        .prepare('SELECT row_id FROM event_legacy_ids WHERE event_id = ? AND legacy_id = ?')
        .get(eventId, legacyId);
      return row ? Number(row.row_id) : null;
    },

    /**
     * The row id for a legacy id, given a new one the first time it is seen.
     * @param {number} eventId
     * @param {string} legacyId
     * @returns {number}
     */
    rowId(eventId, legacyId) {
      const found = this.find(eventId, legacyId);
      if (found !== null) return found;
      const row = db
        .prepare(
          `INSERT INTO event_legacy_ids (event_id, legacy_id, row_id)
           VALUES (?, ?, (SELECT COALESCE(MAX(row_id), 0) + 1 FROM event_legacy_ids
                          WHERE event_id = ?))
           RETURNING row_id`,
        )
        .get(eventId, legacyId, eventId);
      return Number(row?.row_id);
    },
  };
}
