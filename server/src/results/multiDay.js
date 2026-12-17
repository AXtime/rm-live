// SPDX-License-Identifier: AGPL-3.0-only

// Multi-day events (L22, sync-protocol "Multi-day events"). RM works out every combined place
// and sends it on the entries of day 2 and later; live only adds what RM leaves to it: the days
// as links, and the drivers of earlier days who didn't come back, who have no entry on the day
// being shown. Pure: callers load the rows.

/**
 * A multi-day event as the public sees it on a day's page: each day by its address on the club
 * site instead of RM's live id (`pathId` null for a day not on live).
 * @typedef {object} PublicMultiDay
 * @property {string} name
 * @property {number} dayNumber
 * @property {number} dayCount
 * @property {'combined' | 'each_day'} pointsFrom
 * @property {'unranked' | 'after'} missingDay
 * @property {{ dayNumber: number, date: string, name: string, pathId: string | null }[]} days
 */

/**
 * @param {import('../db/repos/events.js').MultiDay | null} multiDay
 * @param {ReadonlyMap<string, { pathId: string }> | ReadonlyMap<string, string>} visible The club's
 *   visible events by live id (an address, or an object with one).
 * @returns {PublicMultiDay | null}
 */
export function publicMultiDay(multiDay, visible) {
  if (!multiDay) return null;
  return {
    name: multiDay.name,
    dayNumber: multiDay.dayNumber,
    dayCount: multiDay.days.length,
    pointsFrom: multiDay.pointsFrom,
    missingDay: multiDay.missingDay,
    days: multiDay.days.map((d, i) => {
      const found = d.liveId ? visible.get(d.liveId) : undefined;
      return {
        dayNumber: i + 1,
        date: d.date,
        name: d.name,
        pathId: found === undefined ? null : typeof found === 'string' ? found : found.pathId,
      };
    }),
  };
}

/**
 * An entry of one day, as stored: RM's id and the participant fields.
 * @typedef {{ id: number } & Record<string, unknown>} DayEntry
 */

/**
 * A driver of an earlier day who has no entry on the day shown: their last day's entry, with
 * that day's number and each day's best up to the day shown (0 after they stopped).
 * @typedef {DayEntry & { dayNumber: number, dayBestMs: number[], dayBestPaxMs: number[] }} NotBack
 */

/**
 * The drivers of days 1 to k-1 who didn't come back by day k (sync-protocol: an entry of day d
 * that no entry of day d + 1 points to with `previousDayId`), as RM's own combined board does: a
 * driver who skips a day and comes back is listed once per stretch, since RM links an entry only
 * to the day before. A day whose next day isn't on live,
 * or was sent by an RM that doesn't send `previousDayId` yet, can't be told apart, so its drivers
 * are left out rather than listed twice.
 * @param {(DayEntry[] | null)[]} days Every day's entries up to and including day k, day 1 first;
 *   null for a day not on live.
 * @returns {NotBack[]}
 */
export function driversNotBack(days) {
  const k = days.length;
  /** @type {NotBack[]} */
  const out = [];
  for (let d = k - 1; d >= 1; d--) {
    const rows = days[d - 1];
    const next = days[d];
    // A next day with no entries yet (early on its morning): nobody has come back so far.
    if (!rows || !next || (next.length > 0 && !next.some((e) => 'previousDayId' in e))) continue;
    const continued = new Set(next.map((e) => e.previousDayId).filter((id) => id != null));
    for (const e of rows) {
      if (continued.has(e.id)) continue;
      out.push({
        ...e,
        dayNumber: d,
        dayBestMs: padded(d === 1 ? [Number(e.bestMs) || 0] : e.dayBestMs, d, k),
        dayBestPaxMs: padded(d === 1 ? [Number(e.bestPaxMs) || 0] : e.dayBestPaxMs, d, k),
      });
    }
  }
  return out;
}

/**
 * Day bests for days 1 to `d`, then zeros up to day `k`.
 * @param {unknown} bests
 * @param {number} d
 * @param {number} k
 */
function padded(bests, d, k) {
  const list = Array.isArray(bests) ? bests : [];
  return Array.from({ length: k }, (_, i) => (i < d ? Number(list[i]) || 0 : 0));
}
