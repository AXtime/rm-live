// SPDX-License-Identifier: AGPL-3.0-only

// The three ways to look at an event's results (Table, Classes, Live), as in RM 3's Results page.
// Pure helpers: they pick and word what RM already computed, nothing here scores.

import { classGroupOf, formatGap, groupUsesPax, recentRuns } from './results.js';

/** @typedef {import('./results.js').Participant} Participant */
/** @typedef {import('./results.js').Run} Run */
/** @typedef {'table' | 'classes' | 'live'} ResultsView */

/** The views, in the order the header shows them. */
export const RESULT_VIEWS = Object.freeze(
  /** @type {const} */ ([
    { key: 'table', label: 'Table' },
    { key: 'classes', label: 'Classes' },
    { key: 'live', label: 'Live' },
  ]),
);

/**
 * The view a `?view=` value names; anything else is the table.
 * @param {unknown} value
 * @returns {ResultsView}
 */
export function viewOf(value) {
  return value === 'classes' || value === 'live' ? value : 'table';
}

/**
 * Each driver's finished runs in their order, by driver id. With `skipReruns`, reruns are left
 * out: they don't use up a run, so in the Table view's Run 1, Run 2… columns they'd push the
 * real runs into the wrong column (the driver's details still list them).
 * @param {readonly Run[]} runs
 * @param {{ skipReruns?: boolean }} [options]
 * @returns {Map<number, Run[]>}
 */
export function runsByDriver(runs, { skipReruns = false } = {}) {
  /** @type {Map<number, Run[]>} */
  const by = new Map();
  for (const run of runs) {
    if (run.status !== 'F' || (skipReruns && run.penalty === 'rerun')) continue;
    const list = by.get(run.participantId);
    if (list) list.push(run);
    else by.set(run.participantId, [run]);
  }
  for (const list of by.values()) {
    list.sort((a, b) => a.driverRunNumber - b.driverRunNumber || a.runNumber - b.runNumber);
  }
  return by;
}

/**
 * How many run columns the table needs: the most runs any driver has, at least 1.
 * @param {Map<number, Run[]>} byDriver
 */
export function runSlots(byDriver) {
  let most = 1;
  for (const list of byDriver.values()) most = Math.max(most, list.length);
  return most;
}

/**
 * Class groups with their drivers, groups with runs first (each in name order), for the class board.
 * @param {readonly Participant[]} participants
 * @param {readonly string[]} groups In name order.
 */
export function boardGroups(participants, groups) {
  const list = groups.map((group) => {
    const members = participants.filter((p) => classGroupOf(p) === group);
    // Any run, a DNF or rerun too, makes it results; only a class nobody has run in waits.
    return { group, size: members.length, timed: members.some((p) => p.totalRuns > 0) };
  });
  return [...list.filter((g) => g.timed), ...list.filter((g) => !g.timed)];
}

/**
 * Where a driver stands in their class, in words: who to catch and by how much.
 * @param {Pick<Participant, 'rankClass' | 'diffClassMs' | 'diffPrevClassMs'>} p
 */
export function gapNote(p) {
  if (!p.rankClass) return 'No time yet';
  if (p.rankClass === 1) return 'Leading the class';
  const ahead = `${formatGap(p.diffPrevClassMs) || '+0.000'} to P${p.rankClass - 1}`;
  return p.rankClass === 2 ? ahead : `${ahead} · ${formatGap(p.diffClassMs)} to the lead`;
}

/**
 * Whether a run is its driver's best counted time.
 * @param {Run} run
 * @param {Participant} driver
 */
export const isBestRun = (run, driver) =>
  run.timeOffBestMs > 0 || (!run.penalty && run.totalMs > 0 && run.totalMs === driver.bestMs);

/**
 * A card for each followed driver: class place, best, last run and the gap ahead.
 * @param {readonly Participant[]} followed
 * @param {readonly Participant[]} participants Everyone, for class sizes.
 * @param {Map<number, Run[]>} byDriver
 */
export function followCards(followed, participants, byDriver) {
  return followed.map((driver) => {
    const group = classGroupOf(driver);
    const members = participants.filter((p) => classGroupOf(p) === group);
    const runs = byDriver.get(driver.id) ?? [];
    const lastRun = runs.at(-1) ?? null;
    return {
      driver,
      group,
      place: driver.rankClass,
      size: members.length,
      // A class placed on PAX time shows its PAX best (labelled so); runs stay raw totals.
      usesPax: groupUsesPax(members),
      bestMs: groupUsesPax(members) ? driver.bestPaxMs : driver.bestMs,
      lastRun,
      lastIsBest: lastRun !== null && isBestRun(lastRun, driver),
      gapNote: gapNote(driver),
    };
  });
}

const PENALTY_WORDS = Object.freeze({ dnf: 'DNF', off: 'Off course', rerun: 'Rerun' });

/** @param {Run} run */
const hasTime = (run) => !run.penalty && run.totalMs > 0;

/**
 * What a finished run did, in a few words: `Now P3 in SS`, `No improvement · P2 in SS`.
 * @param {Run} run
 * @param {Participant} driver
 * @param {boolean} hadTime Whether the driver had a time before this run.
 */
export function finishNote(run, driver, hadTime) {
  const place = run.rankClass ? `P${run.rankClass} in ${classGroupOf(driver)}` : '';
  const words = (/** @type {string} */ what) => [what, place].filter(Boolean).join(' · ');
  if (run.penalty) return words(PENALTY_WORDS[run.penalty]);
  if (!hasTime(run)) return words('');
  const best = run.timeOffBestMs > 0 || !hadTime;
  if (best && run.rankOverall === 1) return words('Top time of the day');
  if (run.timeOffBestMs > 0) return place ? `Now ${place}` : 'New best';
  if (!hadTime) return words('First time');
  return words('No improvement');
}

/**
 * The latest finishes, newest first, with what each did and how it moved its class place
 * (RM's `rankClassChange` is the new place − the old one, so up is negative).
 * @param {readonly Run[]} runs
 * @param {Map<number, Participant>} drivers
 * @param {Map<number, Run[]>} byDriver
 * @param {number} limit
 */
export function latestFinishes(runs, drivers, byDriver, limit) {
  return recentRuns(runs, limit).flatMap((run) => {
    const driver = drivers.get(run.participantId);
    if (!driver) return [];
    const earlier = (byDriver.get(run.participantId) ?? []).filter(
      (r) => r.runNumber < run.runNumber,
    );
    const hadTime = earlier.some(hasTime);
    return [
      {
        run,
        driver,
        isBest: hasTime(run) && (run.timeOffBestMs > 0 || !hadTime),
        move: -run.rankClassChange || 0,
        note: finishNote(run, driver, hadTime),
      },
    ];
  });
}
