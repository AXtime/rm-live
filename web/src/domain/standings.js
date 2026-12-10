// SPDX-License-Identifier: AGPL-3.0-only

// Season standings as RM 3 sends them (L14): helpers for the standings page (L15). Live never
// computes points; it only shows them.

/**
 * @typedef {object} StandingsEntry
 * @property {string} name
 * @property {string} classKey
 * @property {number} rank
 * @property {number | null} priorRank
 * @property {number} totalE3
 * @property {number} totalWithDropsE3
 * @property {number} eventCount
 * @property {boolean} qualified
 * @property {(number | null)[]} points One per event, in event order.
 * @property {number[]} dropped Indexes of events left out of the total with drops.
 */

/** @typedef {'class' | 'pax' | 'ladies' | 'rookie'} BoardName */

/** The boards in the order the page offers them, with their tab labels. */
export const BOARDS = Object.freeze(
  /** @type {const} */ ([
    { id: 'class', label: 'Class' },
    { id: 'pax', label: 'PAX' },
    { id: 'ladies', label: 'Ladies' },
    { id: 'rookie', label: 'Rookies' },
  ]),
);

/**
 * Points as people read them (as RM 3 shows them): whole points without decimals ("100"), others
 * with up to three ("97.5", "987.654").
 * @param {number | null | undefined} e3
 */
export function pointsText(e3) {
  if (e3 === null || e3 === undefined) return '';
  const whole = Math.trunc(e3 / 1000);
  const frac = Math.abs(e3 % 1000);
  if (frac === 0) return String(whole);
  return `${e3 < 0 && whole === 0 ? '-' : ''}${whole}.${String(frac).padStart(3, '0').replace(/0+$/, '')}`;
}

/**
 * How a driver moved since the event before: `{ dir: 'up', by: 2 }`, `down`, `same`, or `new` when
 * they had no place then.
 * @param {Pick<StandingsEntry, 'rank' | 'priorRank'>} e
 * @returns {{ dir: 'up' | 'down' | 'same' | 'new', by: number }}
 */
export function movement(e) {
  if (e.priorRank === null) return { dir: 'new', by: 0 };
  const by = e.priorRank - e.rank;
  if (by > 0) return { dir: 'up', by };
  if (by < 0) return { dir: 'down', by: -by };
  return { dir: 'same', by: 0 };
}

/**
 * The class board split into its classes, in the order RM sent them (class name order).
 * @param {readonly StandingsEntry[]} entries
 * @returns {{ classKey: string, entries: StandingsEntry[] }[]}
 */
export function classGroups(entries) {
  /** @type {Map<string, StandingsEntry[]>} */
  const groups = new Map();
  for (const e of entries) {
    const list = groups.get(e.classKey);
    if (list) list.push(e);
    else groups.set(e.classKey, [e]);
  }
  return [...groups].map(([classKey, list]) => ({ classKey, entries: list }));
}

/**
 * Filter a board by driver name (any part, any case).
 * @param {readonly StandingsEntry[]} entries
 * @param {string} query
 */
export function searchEntries(entries, query) {
  const q = query.trim().toLowerCase();
  return q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : [...entries];
}

/**
 * The season's rules in a sentence, or '' when there are none to tell.
 * @param {{ classMaxEvents: number, paxMaxEvents: number, eventsToQualify: number }} season
 * @param {BoardName} board
 */
export function rulesText(season, board) {
  const best = board === 'class' ? season.classMaxEvents : season.paxMaxEvents;
  const parts = [];
  if (best > 0)
    parts.push(`Each driver’s best ${best} ${best === 1 ? 'event counts' : 'events count'}.`);
  if (season.eventsToQualify > 0) {
    parts.push(
      `${season.eventsToQualify} ${season.eventsToQualify === 1 ? 'event' : 'events'} to qualify.`,
    );
  }
  return parts.join(' ');
}
