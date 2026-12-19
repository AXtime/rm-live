// SPDX-License-Identifier: AGPL-3.0-only

// An event's counts from RM (L37, RM phase 18 P18.7; "Event numbers" in sync-protocol.md), for the
// event page's By the numbers card.

/**
 * @typedef {object} EventNumbers
 * @property {number} entries
 * @property {number} drivers
 * @property {number} firstTimers
 * @property {number} runs
 * @property {number} cones
 * @property {number} dnfs
 * @property {number} reruns
 * @property {number} runsPerHour
 * @property {{ session: number, runs: number, runsPerHour: number }[]} heats
 * @property {{ name: string, count: number }[]} classes
 */

/**
 * The card's tiles, in order. Runs per hour only once there is one; first-timers, DNFs and reruns
 * only when there are any, so a quiet day's card stays short.
 * @param {EventNumbers} n
 * @returns {{ key: string, label: string, value: string }[]}
 */
export function numberTiles(n) {
  const fmt = (/** @type {number} */ x) => x.toLocaleString('en-US');
  /** @type {[string, string, number, boolean][]} */
  const all = [
    ['entries', 'Entries', n.entries, true],
    ['drivers', 'Drivers', n.drivers, n.drivers !== n.entries],
    ['firstTimers', 'First-timers', n.firstTimers, n.firstTimers > 0],
    ['runs', 'Runs', n.runs, true],
    ['cones', 'Cones', n.cones, true],
    ['dnfs', 'DNFs', n.dnfs, n.dnfs > 0],
    ['reruns', 'Reruns', n.reruns, n.reruns > 0],
    ['runsPerHour', 'Runs per hour', n.runsPerHour, n.runsPerHour > 0],
  ];
  return all
    .filter(([, , , show]) => show)
    .map(([key, label, x]) => ({ key, label, value: fmt(x) }));
}
