// SPDX-License-Identifier: AGPL-3.0-only
import { eventRowsRepo, eventsRepo } from '../db/repos/events.js';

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
// - Removing the event keeps a watermark (removed_at); changes at or below it are ignored.

/**
 * What happened to one event of a request.
 * @typedef {object} EventOutcome
 * @property {string} liveId
 * @property {string} pathId Empty when the event isn't known (resync asked).
 * @property {boolean} resync RM should send the event whole.
 * @property {'applied' | 'stale' | 'ignored'} result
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
      } else if (snapshotId < event.maxMark) {
        // An older snapshot that arrived late; newer changes already came.
        outcomes.push({
          liveId: sent.liveId,
          pathId: event.pathId,
          resync: false,
          result: 'stale',
        });
        continue;
      }
      rows.removeAll(event.id, snapshotId);
      events.setSnapshotMark(event.id, snapshotId);
      for (const change of sent.changes) applyChange(change, event.id, true);
      events.raiseMaxMark(event.id, snapshotId);
      outcomes.push({
        liveId: sent.liveId,
        pathId: event.pathId,
        resync: false,
        result: 'applied',
      });
      continue;
    }

    if (!event || event.epoch !== body.epoch) {
      outcomes.push({
        liveId: sent.liveId,
        pathId: event?.pathId ?? '',
        resync: true,
        result: 'ignored',
      });
      continue;
    }
    const current = event;
    // A whole send covers every row, even ones it didn't hold: older changes are ignored.
    const snapshotMark = events.snapshotMark(current.id);
    for (const change of sent.changes) {
      if (change.id <= snapshotMark) continue;
      // Re-read the event's removal mark: an earlier change in this batch may have set it.
      const removedAt = events.removedAt(current.id);
      if (removedAt != null && change.id <= removedAt) continue;
      applyChange(change, current.id, false);
    }
    const highest = Math.max(0, ...sent.changes.map((c) => c.id));
    events.raiseMaxMark(current.id, highest);
    outcomes.push({ liveId: sent.liveId, pathId: event.pathId, resync: false, result: 'applied' });
  }
  return outcomes;

  /**
   * @param {import('../api/schemas/ingest.js').IngestChange} change
   * @param {number} eventId
   * @param {boolean} snapshot Part of a whole-event send: marks were already reset to its id.
   */
  function applyChange(change, eventId, snapshot) {
    if (change.kind === 'event') {
      if (!snapshot && change.id <= events.eventMark(eventId)) return;
      if (change.deleted) {
        events.setRemoved(eventId, change.id, change.id);
        return;
      }
      events.setFields(
        eventId,
        /** @type {import('../db/repos/events.js').EventFields} */ (
          /** @type {unknown} */ (change.data)
        ),
        change.id,
      );
      events.setRemoved(eventId, null, change.id);
      return;
    }
    // Stats are one object per event, so their row id is always 0.
    const rowId = change.kind === 'stats' ? 0 : change.rowId;
    if (!snapshot) {
      const mark = rows.mark(eventId, change.kind, rowId);
      if (mark != null && change.id <= mark) return;
    }
    rows.put(eventId, change.kind, rowId, change.id, change.deleted ? null : change.data);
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
function uniquePathId(events, clubId, date, name) {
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
