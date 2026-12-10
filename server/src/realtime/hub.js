// SPDX-License-Identifier: AGPL-3.0-only
import { EventEmitter } from 'node:events';

/**
 * Carries event updates from ingest (after its transaction commits) to whatever pushes them to
 * viewers: the socket layer, and later RM 2.3's compatibility routes too. One process, so an
 * in-memory emitter is enough.
 * @typedef {object} Hub
 * @property {(eventId: number, update: import('../ingest/apply.js').Update) => void} publish
 * @property {(listener: (eventId: number, update: import('../ingest/apply.js').Update) => void) => () => void} subscribe
 *   Returns a function that unsubscribes.
 * @property {(clubId: number) => void} clubGone A club was suspended, merged away or deleted
 *   (L9): its viewers are let go.
 * @property {(listener: (clubId: number) => void) => () => void} onClubGone
 */

/** @returns {Hub} */
export function createHub() {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  return {
    publish(eventId, update) {
      emitter.emit('update', eventId, update);
    },
    subscribe(listener) {
      emitter.on('update', listener);
      return () => emitter.off('update', listener);
    },
    clubGone(clubId) {
      emitter.emit('club-gone', clubId);
    },
    onClubGone(listener) {
      emitter.on('club-gone', listener);
      return () => emitter.off('club-gone', listener);
    },
  };
}
