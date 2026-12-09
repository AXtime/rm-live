// SPDX-License-Identifier: AGPL-3.0-only

// One event's results in the page, kept current from pushed updates (docs/public-api.md).

/**
 * @typedef {object} EventState
 * @property {Record<string, any>} event
 * @property {number} seq
 * @property {Map<number, import('./results.js').Participant>} participants
 * @property {Map<number, import('./results.js').Run>} runs
 * @property {Record<string, any> | null} stats
 */

/**
 * @param {{ event: Record<string, any>, seq: number, participants: any[], runs: any[], stats: any }} snapshot
 * @returns {EventState}
 */
export function fromSnapshot(snapshot) {
  return {
    event: snapshot.event,
    seq: snapshot.seq,
    participants: new Map(snapshot.participants.map((p) => [p.id, p])),
    runs: new Map(snapshot.runs.map((r) => [r.id, r])),
    stats: snapshot.stats,
  };
}

/**
 * Apply one pushed update.
 * @param {EventState} state Changed in place.
 * @param {{ seq: number, full: boolean, removed: boolean, event: Record<string, any> | null, rows: { kind: string, id: number, data: any }[] }} update
 * @returns {'applied' | 'old' | 'reload' | 'removed'} `reload`: load the event again over HTTP.
 */
export function applyUpdate(state, update) {
  if (update.seq <= state.seq) return 'old';
  if (update.removed) return 'removed';
  if (update.full || update.seq !== state.seq + 1) return 'reload';
  if (update.event) state.event = { ...state.event, ...update.event };
  for (const row of update.rows) {
    if (row.kind === 'stats') {
      state.stats = row.data;
      continue;
    }
    const map = row.kind === 'participant' ? state.participants : state.runs;
    if (row.data === null) map.delete(row.id);
    else map.set(row.id, { id: row.id, ...row.data });
  }
  state.seq = update.seq;
  return 'applied';
}
