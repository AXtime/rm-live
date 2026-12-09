// SPDX-License-Identifier: AGPL-3.0-only

// Showing results that RM computed. RM sends every place, gap and PAX time, so nothing here
// scores: it only picks, sorts and formats (rules from axtimerm server/src/domain/scoring).

/**
 * A driver as the snapshot and updates carry them (conversion/sync-protocol.md).
 * @typedef {object} Participant
 * @property {number} id
 * @property {string} firstName
 * @property {string} lastName
 * @property {string} carNumber
 * @property {number | null} carYear
 * @property {string} carMake
 * @property {string} carModel
 * @property {string} carColor
 * @property {string} className
 * @property {string} paxClass
 * @property {number} paxIndexE4
 * @property {boolean} isLadies
 * @property {boolean} isFun
 * @property {boolean} isRookie
 * @property {number | null} runGroupId
 * @property {number} bestMs
 * @property {number} bestPaxMs
 * @property {number} totalRuns
 * @property {number} countedRuns
 * @property {number} totalCones
 * @property {number} rankOverall
 * @property {number} diffOverallMs
 * @property {number} diffPrevOverallMs
 * @property {number} rankPax
 * @property {number} diffPaxMs
 * @property {number} diffPrevPaxMs
 * @property {number} rankClass
 * @property {number} diffClassMs
 * @property {number} diffPrevClassMs
 */

/**
 * @typedef {object} Run
 * @property {number} id
 * @property {number} participantId
 * @property {number} runNumber
 * @property {number} driverRunNumber
 * @property {number} session
 * @property {'Q' | 'F'} status
 * @property {number} rawMs
 * @property {number} cones
 * @property {'' | 'dnf' | 'off' | 'rerun'} penalty
 * @property {number} totalMs
 * @property {number} paxMs
 * @property {{ station: number, cones: number }[]} coneHits
 * @property {number | null} finishedAt
 * @property {number} rankOverall
 * @property {number} rankClass
 * @property {number} rankPax
 * @property {number} rankOverallChange
 * @property {number} rankClassChange
 * @property {number} rankPaxChange
 * @property {number} timeOffBestMs
 * @property {number} timeOffPaxMs
 */

/** @typedef {'overall' | 'class' | 'pax'} View */

const PENALTY_LABELS = Object.freeze({ dnf: 'DNF', off: 'OFF', rerun: 'RRN' });

/**
 * A time as autocross results show it: seconds with three decimals (`45.123`). No time is ''.
 * @param {number} ms
 */
export function formatTime(ms) {
  if (!(ms > 0)) return '';
  const whole = Math.trunc(ms);
  return `${Math.floor(whole / 1000)}.${String(whole % 1000).padStart(3, '0')}`;
}

/**
 * A gap: `+0.512`, or '' when there is none.
 * @param {number} ms
 */
export function formatGap(ms) {
  return ms > 0 ? `+${formatTime(ms)}` : '';
}

/**
 * What a run shows in place of, or next to, its time: DNF, OFF, RRN, or `+2` for cones.
 * @param {Pick<Run, 'penalty' | 'cones'>} run
 */
export function penaltyText(run) {
  if (run.penalty) return PENALTY_LABELS[run.penalty];
  return run.cones > 0 ? `+${run.cones}` : '';
}

/**
 * Cones by station when RM knows them: `1 @ Station 4, 1 @ Station 7`.
 * @param {Pick<Run, 'coneHits' | 'cones'>} run
 */
export function coneDetail(run) {
  if (!run.coneHits?.length)
    return run.cones > 0 ? `${run.cones} cone${run.cones === 1 ? '' : 's'}` : '';
  return run.coneHits.map((h) => `${h.cones} @ Station ${h.station}`).join(', ');
}

/** @param {Pick<Participant, 'firstName' | 'lastName'>} p */
export const driverName = (p) => `${p.firstName} ${p.lastName}`.trim();

/** @param {Pick<Participant, 'carYear' | 'carColor' | 'carMake' | 'carModel'>} p */
export const carText = (p) =>
  [p.carYear, p.carColor, p.carMake, p.carModel].filter((x) => x !== null && x !== '').join(' ');

/**
 * The group a driver is placed in for class results: their PAX class when the class has one.
 * @param {Pick<Participant, 'className' | 'paxClass'>} p
 */
export const classGroupOf = (p) => p.paxClass || p.className.replaceAll(':', '');

/**
 * The class groups present, in name order.
 * @param {readonly Participant[]} participants
 */
export function classGroups(participants) {
  return [...new Set(participants.map(classGroupOf))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/**
 * Whether a class group is placed on PAX time (when any of its drivers has a PAX class).
 * @param {readonly Participant[]} members
 */
export const groupUsesPax = (members) => members.some((p) => p.paxClass !== '');

/**
 * One line of the standings.
 * @typedef {object} Standing
 * @property {Participant} driver
 * @property {number} rank 0 when the driver has no time yet.
 * @property {number} timeMs The time this view ranks on.
 * @property {number} gapMs To the leader.
 * @property {number} gapPrevMs To the driver ahead.
 */

/**
 * The standings for a view: placed drivers in order, then drivers without a time by car number.
 * For `class`, only the drivers of `group`.
 * @param {readonly Participant[]} participants
 * @param {View} view
 * @param {string} [group]
 * @returns {Standing[]}
 */
export function standings(participants, view, group = '') {
  let members = participants;
  let usePax = view === 'pax';
  if (view === 'class') {
    members = participants.filter((p) => classGroupOf(p) === group);
    usePax = groupUsesPax(members);
  }
  // FUN drivers have no PAX place.
  if (view === 'pax') members = members.filter((p) => !p.isFun);
  const rows = members.map((p) => {
    if (view === 'overall') {
      return {
        driver: p,
        rank: p.rankOverall,
        timeMs: p.bestMs,
        gapMs: p.diffOverallMs,
        gapPrevMs: p.diffPrevOverallMs,
      };
    }
    if (view === 'pax') {
      return {
        driver: p,
        rank: p.rankPax,
        timeMs: p.bestPaxMs,
        gapMs: p.diffPaxMs,
        gapPrevMs: p.diffPrevPaxMs,
      };
    }
    return {
      driver: p,
      rank: p.rankClass,
      timeMs: usePax ? p.bestPaxMs : p.bestMs,
      gapMs: p.diffClassMs,
      gapPrevMs: p.diffPrevClassMs,
    };
  });
  return rows.sort(
    (a, b) =>
      (a.rank || Number.POSITIVE_INFINITY) - (b.rank || Number.POSITIVE_INFINITY) ||
      a.driver.carNumber.localeCompare(b.driver.carNumber, 'en', { numeric: true }) ||
      a.driver.id - b.driver.id,
  );
}

/**
 * The most recent finished runs, newest first.
 * @param {readonly Run[]} runs
 * @param {number} count
 */
export function recentRuns(runs, count) {
  return runs
    .filter((r) => r.status === 'F')
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0) || b.runNumber - a.runNumber)
    .slice(0, count);
}

/**
 * The car queue: runs not yet finished, in run order.
 * @param {readonly Run[]} runs
 */
export function queue(runs) {
  return runs.filter((r) => r.status === 'Q').sort((a, b) => a.runNumber - b.runNumber);
}

/**
 * A driver's finished runs in their order.
 * @param {readonly Run[]} runs
 * @param {number} participantId
 */
export function runsOf(runs, participantId) {
  return runs
    .filter((r) => r.participantId === participantId && r.status === 'F')
    .sort((a, b) => a.driverRunNumber - b.driverRunNumber || a.runNumber - b.runNumber);
}

/**
 * Whether a run improved its driver's best (RM sends how much as `timeOffBestMs`).
 * @param {Pick<Run, 'timeOffBestMs'>} run
 */
export const improved = (run) => run.timeOffBestMs > 0;

/**
 * Drivers whose name contains `query`, or whose car number is exactly it; at most `limit`.
 * @param {readonly Participant[]} participants
 * @param {string} query
 * @param {number} [limit]
 */
export function searchDrivers(participants, query, limit = 10) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return participants
    .filter((p) => p.carNumber.toLowerCase() === q || driverName(p).toLowerCase().includes(q))
    .slice(0, limit);
}
