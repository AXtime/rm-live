// SPDX-License-Identifier: AGPL-3.0-only

// Combined results of a multi-day event (L22). RM sends every combined place and time on the
// entries of day 2 and later (sync-protocol "Multi-day events"); the server adds the earlier
// days' drivers who didn't come back. Nothing here scores: it picks, sorts and labels.

import { classGroupOf, groupUsesPax } from './results.js';

/**
 * The days of a multi-day event as a day's page gets them.
 * @typedef {object} MultiDay
 * @property {string} name
 * @property {number} dayNumber
 * @property {number} dayCount
 * @property {'combined' | 'each_day'} pointsFrom
 * @property {'unranked' | 'after'} missingDay
 * @property {{ dayNumber: number, date: string, name: string, pathId: string | null }[]} days
 */

/**
 * A driver's combined fields, on day 2 or later.
 * @typedef {object} CombinedFields
 * @property {number} [combinedMs]
 * @property {number} [combinedPaxMs]
 * @property {number} [combinedDays]
 * @property {number} [rankCombinedOverall]
 * @property {number} [diffCombinedOverallMs]
 * @property {number} [diffPrevCombinedOverallMs]
 * @property {number} [rankCombinedPax]
 * @property {number} [diffCombinedPaxMs]
 * @property {number} [diffPrevCombinedPaxMs]
 * @property {number} [rankCombinedClass]
 * @property {number} [diffCombinedClassMs]
 * @property {number} [diffPrevCombinedClassMs]
 * @property {number} [combinedFlags] Bit 1: changed class (no combined class place); bit 2:
 *   missing a day.
 * @property {number[]} [dayBestMs]
 * @property {number[]} [dayBestPaxMs]
 * @property {number | null} [previousDayId] RM's id of the same driver's entry the day before.
 */

/**
 * A driver of an earlier day who didn't come back: their last day's entry.
 * @typedef {import('./results.js').Participant & CombinedFields & { dayNumber: number,
 *   pathId: string | null }} NotBack
 */

/**
 * One line of a combined board.
 * @typedef {object} CombinedStanding
 * @property {string} key Unique on the board (an earlier day's entry ids are another event's).
 * @property {import('./results.js').Participant & CombinedFields} driver
 * @property {number} rank 0 when RM gave no combined place.
 * @property {number} timeMs The combined time this board ranks on (0 when there is none).
 * @property {number} gapMs
 * @property {number} gapPrevMs
 * @property {number[]} dayBests One per day up to this one (0 = no time or not entered).
 * @property {number} lastDay The last day they drove: this day, or an earlier one.
 * @property {string | null} pathId The page of their last day, for a driver who didn't come back.
 * @property {boolean} classChanged Changed class: no combined class place.
 */

export const CHANGED_CLASS = 1;
export const MISSING_DAY = 2;

/**
 * The combined board for a view, as RM placed it: placed drivers in order, then the unplaced
 * (missing a day) by how many days they have, then their partial total, then car number.
 * @param {readonly (import('./results.js').Participant & CombinedFields)[]} today This day's entries.
 * @param {readonly NotBack[]} notBack
 * @param {number} dayNumber This day's number.
 * @param {import('./results.js').View} view
 * @param {string} [group] For `class`.
 * @returns {CombinedStanding[]}
 */
export function combinedStandings(today, notBack, dayNumber, view, group = '') {
  // The page loads `notBack` once; a driver of the day before who registers later today arrives
  // as an update, linked back by `previousDayId`, and is no longer missing.
  const back = new Set(today.map((p) => p.previousDayId).filter((id) => id != null));
  const gone = notBack.filter((p) => !(p.dayNumber === dayNumber - 1 && back.has(p.id)));
  const everyone = [
    ...today.map((p) => ({ p, lastDay: dayNumber, pathId: null })),
    ...gone.map((p) => ({ p, lastDay: p.dayNumber, pathId: p.pathId })),
  ];
  let members = everyone;
  let usePax = view === 'pax';
  if (view === 'class') {
    members = everyone.filter(({ p }) => classGroupOf(p) === group);
    usePax = groupUsesPax(members.map(({ p }) => p));
  }
  // FUN drivers have no PAX place.
  if (view === 'pax') members = members.filter(({ p }) => !p.isFun);
  const rows = members.map(({ p, lastDay, pathId }) => {
    const bests = (usePax ? p.dayBestPaxMs : p.dayBestMs) ?? [];
    const dayBests = Array.from({ length: dayNumber }, (_, i) => Number(bests[i]) || 0);
    const stillHere = lastDay === dayNumber;
    const [rank, gapMs, gapPrevMs] = stillHere ? placeOf(p, view) : [0, 0, 0];
    const ownTime = usePax ? p.combinedPaxMs : p.combinedMs;
    return {
      key: stillHere ? `d${dayNumber}-${p.id}` : `d${lastDay}-${p.id}`,
      driver: p,
      rank,
      timeMs: stillHere ? Number(ownTime) || 0 : 0,
      gapMs,
      gapPrevMs,
      dayBests,
      lastDay,
      pathId,
      classChanged: ((p.combinedFlags ?? 0) & CHANGED_CLASS) !== 0,
    };
  });
  const days = (/** @type {CombinedStanding} */ r) => r.dayBests.filter((ms) => ms > 0).length;
  const partial = (/** @type {CombinedStanding} */ r) => r.dayBests.reduce((a, b) => a + b, 0);
  return rows.sort(
    (a, b) =>
      (a.rank || Number.POSITIVE_INFINITY) - (b.rank || Number.POSITIVE_INFINITY) ||
      days(b) - days(a) ||
      partial(a) - partial(b) ||
      a.driver.carNumber.localeCompare(b.driver.carNumber, 'en', { numeric: true }) ||
      a.key.localeCompare(b.key),
  );
}

/**
 * RM's combined place and gaps for a view.
 * @param {CombinedFields} p
 * @param {import('./results.js').View} view
 * @returns {[number, number, number]}
 */
function placeOf(p, view) {
  if (view === 'overall')
    return [
      p.rankCombinedOverall ?? 0,
      p.diffCombinedOverallMs ?? 0,
      p.diffPrevCombinedOverallMs ?? 0,
    ];
  if (view === 'pax')
    return [p.rankCombinedPax ?? 0, p.diffCombinedPaxMs ?? 0, p.diffPrevCombinedPaxMs ?? 0];
  return [p.rankCombinedClass ?? 0, p.diffCombinedClassMs ?? 0, p.diffPrevCombinedClassMs ?? 0];
}

/**
 * The class groups on a combined board: this day's and those of the drivers who didn't come back.
 * @param {readonly import('./results.js').Participant[]} today
 * @param {readonly import('./results.js').Participant[]} notBack
 */
export function combinedClassGroups(today, notBack) {
  return [...new Set([...today, ...notBack].map(classGroupOf))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/**
 * Why a line has no combined place, in a few words: "Day 1 only", "Missed day 1", "Changed
 * class". Nothing for a placed line.
 * @param {CombinedStanding} row
 * @param {import('./results.js').View} view
 */
export function unplacedReason(row, view) {
  if (row.rank) return '';
  const missed = row.dayBests.flatMap((ms, i) => (ms > 0 ? [] : [i + 1]));
  if (row.lastDay < row.dayBests.length) {
    return row.lastDay === 1 ? 'Day 1 only' : `Days 1–${row.lastDay} only`;
  }
  if (view === 'class' && row.classChanged) return 'Changed class';
  if (missed.length === row.dayBests.length) return 'No time yet';
  if (missed.length) return `No time on day ${missed.join(', ')}`;
  return '';
}

/**
 * "Day 2 of 2" and the multi-day event's name, for a day's page.
 * @param {MultiDay} multiDay
 */
export const dayLabel = (multiDay) => `Day ${multiDay.dayNumber} of ${multiDay.dayCount}`;

/**
 * Whether a day's page has a combined board: day 2 or later.
 * @param {MultiDay | null | undefined} multiDay
 */
export const hasCombined = (multiDay) => !!multiDay && multiDay.dayNumber >= 2;

/**
 * Groups the club's events so the days of one multi-day event share a row (the club home), in
 * the order the events come (newest first): the row sits where its newest day is. A row of days
 * opens its newest day, where the combined results are.
 * @template {{ pathId: string, multiDay?: MultiDay | null }} E
 * @param {readonly E[]} events
 * @returns {{ key: string, event: E, days: E[] }[]}
 */
export function groupDays(events) {
  /** @type {Map<string, { key: string, event: E, days: E[] }>} */
  const rows = new Map();
  for (const e of events) {
    const m = e.multiDay;
    // The days of one event share their first day: by its address when it is on live, else by
    // its date and the event's name. A lone day still gets its own row.
    const first = m?.days[0];
    const key = m
      ? first?.pathId
        ? `md:${first.pathId}`
        : `md:${m.name}|${first?.date ?? ''}|${m.days.length}`
      : `e:${e.pathId}`;
    const row = rows.get(key);
    if (row) row.days.push(e);
    else rows.set(key, { key, event: e, days: [e] });
  }
  for (const row of rows.values()) {
    row.days.sort((a, b) => (a.multiDay?.dayNumber ?? 0) - (b.multiDay?.dayNumber ?? 0));
  }
  return [...rows.values()];
}
