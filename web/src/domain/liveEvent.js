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

/** Most updates kept while a snapshot is on its way; past this, load again once it lands. */
const MAX_PENDING = 500;

/**
 * Keeps one event's results in step with the server (docs/public-api.md, "How a page stays
 * correct"): updates that arrive while a snapshot is loading wait and are applied on top of it,
 * a snapshot older than an update or join already seen is loaded again, and a removal is final.
 * Each method says what the page should do next.
 */
export function createLiveSync() {
  /** @type {EventState | null} */
  let state = null;
  /** The highest update number seen, from updates and joins. */
  let latest = 0;
  /** @type {Parameters<typeof applyUpdate>[1][]} */
  let pending = [];
  let overflow = false;
  let gone = false;

  return {
    get state() {
      return state;
    },
    get gone() {
      return gone;
    },

    /**
     * A snapshot arrived.
     * @param {Parameters<typeof fromSnapshot>[0]} snapshot
     * @returns {'ready' | 'reload' | 'gone'}
     */
    snapshot(snapshot) {
      if (gone) return 'gone';
      const next = fromSnapshot(snapshot);
      const waiting = pending.sort((a, b) => a.seq - b.seq);
      const lost = overflow;
      pending = [];
      overflow = false;
      for (const update of waiting) {
        const result = applyUpdate(next, update);
        if (result === 'removed') {
          gone = true;
          return 'gone';
        }
        if (result === 'reload') return 'reload';
      }
      if (lost || next.seq < latest) return 'reload';
      state = next;
      return 'ready';
    },

    /**
     * An update was pushed.
     * @param {Parameters<typeof applyUpdate>[1]} update
     * @param {boolean} loading Whether a snapshot is on its way.
     * @returns {'applied' | 'waiting' | 'old' | 'reload' | 'gone'}
     */
    update(update, loading) {
      if (gone) return 'gone';
      latest = Math.max(latest, update.seq);
      if (update.removed && update.seq > (state?.seq ?? 0)) {
        gone = true;
        return 'gone';
      }
      if (loading || !state) {
        if (pending.length < MAX_PENDING) pending.push(update);
        else overflow = true;
        return 'waiting';
      }
      const result = applyUpdate(state, update);
      if (result === 'removed') {
        gone = true;
        return 'gone';
      }
      return result;
    },

    /**
     * The server answered a join with the event's update number then.
     * @param {number} seq
     * @param {boolean} loading
     * @returns {'ok' | 'reload'}
     */
    joined(seq, loading) {
      latest = Math.max(latest, seq);
      if (loading || !state) return 'ok';
      return seq > state.seq ? 'reload' : 'ok';
    },

    /** The event is gone (removed, or the join said not found). */
    remove() {
      gone = true;
    },
  };
}
