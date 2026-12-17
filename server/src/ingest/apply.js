// SPDX-License-Identifier: AGPL-3.0-only
import { eventRowsRepo, eventsRepo } from '../db/repos/events.js';
import { photosRepo } from '../db/repos/photos.js';

// Applying what RM sends, by the rules in conversion/sync-protocol.md:
// - Change ids only compare within one epoch (one RM install, until it restores a backup).
// - A row takes a change only if the change's id is higher than the row's mark. Removals keep
//   their mark, so a late older change can't bring a row back.
// - A whole-event send (full) from a new epoch replaces the event. From the same epoch it is
//   applied only if its id reaches the event's highest mark; rows it doesn't hold are marked
//   removed at its id.
// - A delta (not full) for an unknown event, or from another epoch, is ignored and answered with
//   resync, so RM sends the event whole.
// - A delta at or below the last whole send's id is ignored, even for a row the server never saw.
// - A delta for an event whose club asked for a resync (L8) is ignored and answered with resync.
// - Removing the event keeps a watermark (removed_at); changes at or below it are ignored.
// - Photos (L18) follow the same marks in their own table; a whole send holds the event's
//   published photos. Viewers aren't told about photos yet (the gallery comes in L19).
// - A day of a multi-day event (L22) carries RM's `multiDay` with live ids, which pages never see
//   (they get the days by address): it is left out of what viewers are pushed, and when it changes
//   they reload.

/**
 * What happened to one event of a request.
 * @typedef {object} EventOutcome
 * @property {string} liveId
 * @property {string} pathId Empty when the event isn't known (resync asked).
 * @property {boolean} resync RM should send the event whole.
 * @property {'applied' | 'stale' | 'ignored'} result
 * @property {number} eventId 0 when the event isn't known.
 * @property {number} seq The event's update number after this request (see Update).
 * @property {Update | null} update What viewers need to hear, or null when nothing changed.
 */

/**
 * One push to the event's viewers. `seq` goes up by one for each request that changed the event,
 * so a viewer that sees a gap reloads the whole event. A whole send says only `full`: viewers
 * reload. `removed` means RM took the event down.
 * @typedef {object} Update
 * @property {string} pathId
 * @property {number} seq
 * @property {boolean} full
 * @property {boolean} removed
 * @property {Record<string, unknown> | null} event New event fields, when they changed.
 * @property {{ kind: 'participant' | 'run' | 'stats', id: number, data: Record<string, unknown> | null }[]} rows
 *   Changed rows; `data` null when removed.
 * @property {boolean} [photos] The event's photos changed: a page showing them loads them again
 *   (L19).
 */

/**
 * Apply a checked ingest body for one club. Call inside a transaction.
 * @param {import('../db/sqlite.js').Db} db
 * @param {number} clubId
 * @param {import('../api/schemas/ingest.js').IngestBody} body
 * @returns {EventOutcome[]}
 */
export function applyIngest(db, clubId, body) {
  const events = eventsRepo(db);
  const rows = eventRowsRepo(db);
  const photos = photosRepo(db);
  /** @type {EventOutcome[]} */
  const outcomes = [];

  for (const sent of body.events) {
    let event = events.get(clubId, sent.liveId);

    if (sent.full) {
      const snapshotId = sent.changes[0].id;
      if (!event) {
        const eventChange = sent.changes.find((c) => c.kind === 'event');
        const fields = /** @type {any} */ (eventChange?.data);
        event = events.insert({
          clubId,
          liveId: sent.liveId,
          pathId: uniquePathId(events, clubId, fields?.date ?? '', fields?.name ?? ''),
          epoch: body.epoch,
        });
      } else if (event.epoch !== body.epoch) {
        events.restart(event.id, body.epoch);
        photos.clear(event.id);
      } else if (
        snapshotId < event.maxMark ||
        (snapshotId === events.snapshotMark(event.id) && !event.resyncRequested)
      ) {
        // An older snapshot that arrived late (newer changes already came), or a retry of the
        // snapshot already applied: nothing changes, so viewers aren't told to reload. A retry
        // that answers a club's resync request is applied, which ends the wait.
        outcomes.push({
          liveId: sent.liveId,
          pathId: event.pathId,
          resync: false,
          result: 'stale',
          eventId: event.id,
          seq: event.seq,
          update: null,
        });
        continue;
      }
      rows.removeAll(event.id, snapshotId);
      photos.removeAll(event.id, snapshotId);
      events.setSnapshotMark(event.id, snapshotId);
      events.setResync(event.id, false);
      for (const change of sent.changes) applyChange(change, event.id, true);
      events.raiseMaxMark(event.id, snapshotId);
      const seq = events.bumpSeq(event.id);
      const removed = events.removedAt(event.id) != null;
      outcomes.push({
        liveId: sent.liveId,
        pathId: event.pathId,
        resync: false,
        result: 'applied',
        eventId: event.id,
        seq,
        update: { pathId: event.pathId, seq, full: true, removed, event: null, rows: [] },
      });
      continue;
    }

    // A club asked for the event whole (L8): changes wait until RM sends it. RM can't send a
    // deleted event whole, so its deletion still goes through (and ends the wait).
    const deletion = sent.changes.filter((c) => c.kind === 'event' && c.deleted);
    if (!event || event.epoch !== body.epoch || (event.resyncRequested && deletion.length === 0)) {
      outcomes.push({
        liveId: sent.liveId,
        pathId: event?.pathId ?? '',
        resync: true,
        result: 'ignored',
        eventId: event?.id ?? 0,
        seq: event?.seq ?? 0,
        update: null,
      });
      continue;
    }
    const current = event;
    const changes = event.resyncRequested ? deletion : sent.changes;
    /** Changed rows, the latest change of each, by `kind:id` (a Map keeps it linear). */
    /** @type {Map<string, Update['rows'][number]>} */
    const changed = new Map();
    /** @type {Record<string, unknown> | null} */
    let eventFields = null;
    let removedNow = false;
    let photosChanged = false;
    // A whole send covers every row, even ones it didn't hold: older changes are ignored.
    const snapshotMark = events.snapshotMark(current.id);
    // L22: pages show the days by address, not RM's live ids, so viewers reload when they change.
    const daysBefore = events.multiDayJson(current.id);
    for (const change of changes) {
      if (change.id <= snapshotMark) continue;
      // Re-read the event's removal mark: an earlier change in this batch may have set it.
      const removedAt = events.removedAt(current.id);
      if (removedAt != null && change.id <= removedAt) continue;
      if (!applyChange(change, current.id, false)) continue;
      if (change.kind === 'event') {
        removedNow = change.deleted;
        eventFields = change.deleted ? null : change.data;
      } else if (change.kind === 'photo') {
        photosChanged = true;
      } else {
        const id = change.kind === 'stats' ? 0 : change.rowId;
        // Only the latest change to a row matters to viewers: it moves to the end.
        const key = `${change.kind}:${id}`;
        changed.delete(key);
        changed.set(key, { kind: change.kind, id, data: change.deleted ? null : change.data });
      }
    }
    if (removedNow) events.setResync(current.id, false);
    const highest = Math.max(0, ...changes.map((c) => c.id));
    events.raiseMaxMark(current.id, highest);
    /** @type {Record<string, unknown> | null} */
    let pushedFields = eventFields;
    let daysChanged = false;
    if (eventFields && 'multiDay' in eventFields) {
      const { multiDay: _days, ...rest } = eventFields;
      pushedFields = rest;
      daysChanged = events.multiDayJson(current.id) !== daysBefore;
    }
    const resultsChanged = changed.size > 0 || eventFields !== null || removedNow;
    const touched = resultsChanged || photosChanged;
    const seq = touched ? events.bumpSeq(current.id, { resultsChanged }) : current.seq;
    outcomes.push({
      liveId: sent.liveId,
      pathId: current.pathId,
      resync: false,
      result: 'applied',
      eventId: current.id,
      seq,
      update: touched
        ? {
            pathId: current.pathId,
            seq,
            full: daysChanged,
            removed: removedNow,
            event: pushedFields,
            rows: [...changed.values()],
            photos: photosChanged,
          }
        : null,
    });
  }
  return outcomes;

  /**
   * @param {import('../api/schemas/ingest.js').IngestChange} change
   * @param {number} eventId
   * @param {boolean} snapshot Part of a whole-event send: marks were already reset to its id.
   * @returns {boolean} Whether the change was applied.
   */
  function applyChange(change, eventId, snapshot) {
    if (change.kind === 'event') {
      if (!snapshot && change.id <= events.eventMark(eventId)) return false;
      if (change.deleted) {
        events.setRemoved(eventId, change.id, change.id);
        return true;
      }
      events.setFields(
        eventId,
        /** @type {import('../db/repos/events.js').EventFields} */ (
          /** @type {unknown} */ (change.data)
        ),
        change.id,
      );
      events.setRemoved(eventId, null, change.id);
      return true;
    }
    if (change.kind === 'photo') {
      if (!snapshot) {
        const mark = photos.mark(eventId, change.rowId);
        if (mark != null && change.id <= mark) return false;
      }
      photos.put(
        eventId,
        change.rowId,
        change.id,
        change.deleted
          ? null
          : /** @type {import('../db/repos/photos.js').PhotoData} */ (
              /** @type {unknown} */ (change.data)
            ),
      );
      return true;
    }
    // Stats are one object per event, so their row id is always 0.
    const rowId = change.kind === 'stats' ? 0 : change.rowId;
    if (!snapshot) {
      const mark = rows.mark(eventId, change.kind, rowId);
      if (mark != null && change.id <= mark) return false;
    }
    rows.put(eventId, change.kind, rowId, change.id, change.deleted ? null : change.data);
    return true;
  }
}

/**
 * A readable, unique address for the event on its club's site: `2027-04-12-season-opener`.
 * It is chosen once and kept, so shared links keep working when the event is renamed.
 * @param {ReturnType<typeof eventsRepo>} events
 * @param {number} clubId
 * @param {string} date
 * @param {string} name
 */
export function uniquePathId(events, clubId, date, name) {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  const base = [date, words].filter(Boolean).join('-') || 'event';
  let candidate = base;
  for (let n = 2; events.pathIdTaken(clubId, candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}
