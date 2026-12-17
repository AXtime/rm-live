// SPDX-License-Identifier: AGPL-3.0-only

// The club home (club hub design): which event leads the page, the season list, the standings
// peek, the drivers this viewer follows and the results archive. Pure helpers: the page loads
// the data, these only pick and sort it.

/**
 * @typedef {import('../api/events.js').EventSummary} EventSummary
 * @typedef {import('./results.js').Participant} Participant
 * @typedef {import('./standings.js').StandingsEntry} StandingsEntry
 */

/**
 * The event the page leads with: today's (the most recently updated, if a club runs two), else
 * the latest that has happened (RM may publish a later one ahead of its day), else the soonest
 * to come. `live` says it is today's; `alsoToday` lists the day's other events.
 * @param {readonly EventSummary[]} events Newest first, as the API sends them.
 * @param {string} today YYYY-MM-DD in the club's time zone.
 * @returns {{ event: EventSummary, live: boolean, alsoToday: EventSummary[] } | null}
 */
export function featuredEvent(events, today) {
  const todays = events.filter((e) => e.date === today);
  if (todays.length) {
    const event = todays.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    return { event, live: true, alsoToday: todays.filter((e) => e !== event) };
  }
  const event = events.find((e) => e.date < today) ?? events.at(-1);
  return event ? { event, live: false, alsoToday: [] } : null;
}

/**
 * The season an event belongs to, for grouping: RM's season name, else the event's year, else
 * 'Other' (as the server groups them).
 * @param {Pick<EventSummary, 'seasonName' | 'date'>} e
 */
export const seasonOf = (e) => e.seasonName || e.date.slice(0, 4) || 'Other';

/**
 * The seasons of a list of events with their counts, latest first: the season switch's fallback
 * when the server's full list can't be had (it then holds only these events' seasons).
 * @param {readonly EventSummary[]} events Newest first.
 * @returns {import('../api/events.js').EventSeason[]}
 */
export function seasonsOf(events) {
  /** @type {Map<string, import('../api/events.js').EventSeason>} */
  const seasons = new Map();
  for (const e of events) {
    const season = seasonOf(e);
    const s = seasons.get(season);
    if (s) {
      s.events += 1;
      if (e.date < s.firstDate) s.firstDate = e.date;
    } else seasons.set(season, { season, events: 1, firstDate: e.date, lastDate: e.date });
  }
  return [...seasons.values()];
}

/**
 * The seasons whose events are all in a list already loaded (the newest events, for the featured
 * event), so the season switch needn't ask for them again.
 * @param {readonly EventSummary[]} events
 * @param {readonly { season: string, events: number }[]} seasons With their counts, from the API.
 * @returns {Map<string, EventSummary[]>}
 */
export function loadedSeasons(events, seasons) {
  /** @type {Map<string, EventSummary[]>} */
  const loaded = new Map();
  for (const s of seasons) {
    const its = events.filter((e) => seasonOf(e) === s.season);
    if (its.length === s.events) loaded.set(s.season, its);
  }
  return loaded;
}

/**
 * The top of a standings board for the home page. PAX: the first `count` places. Class: each
 * class's leader, in the order RM sent the classes, as many as `count`.
 * @param {Partial<Record<string, StandingsEntry[]>>} boards
 * @param {'pax' | 'class'} board
 * @param {number} [count]
 * @returns {StandingsEntry[]}
 */
export function standingsPeek(boards, board, count = 5) {
  const entries = boards[board] ?? [];
  if (board === 'pax') return [...entries].sort((a, b) => a.rank - b.rank).slice(0, count);
  /** @type {Map<string, StandingsEntry>} */
  const leaders = new Map();
  for (const e of entries) {
    const held = leaders.get(e.classKey);
    if (!held || e.rank < held.rank) leaders.set(e.classKey, e);
  }
  return [...leaders.values()].slice(0, count);
}

/**
 * Drivers this viewer follows at the event: on the event page's watch list (by entry id) or with
 * notifications on (by car number). Best overall place first; drivers without one last.
 * @param {readonly Participant[]} participants
 * @param {ReadonlySet<number>} watched Entry ids.
 * @param {ReadonlySet<string>} cars Car numbers, upper case.
 * @returns {Participant[]}
 */
export function followedDrivers(participants, watched, cars) {
  const place = (/** @type {Participant} */ p) => p.rankOverall || Number.POSITIVE_INFINITY;
  return participants
    .filter((p) => watched.has(p.id) || cars.has(p.carNumber.trim().toUpperCase()))
    .sort((a, b) => place(a) - place(b) || a.carNumber.localeCompare(b.carNumber));
}

/**
 * A place as people say it: 1st, 2nd, 3rd, 11th, 22nd. Nothing for no place.
 * @param {number} n
 */
export function ordinal(n) {
  if (!(n > 0)) return '';
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

/**
 * The monogram on the club's masthead: its short name, else the initials of its name.
 * @param {{ name: string, shortName?: string }} club
 */
export function monogram(club) {
  const short = (club.shortName ?? '').trim();
  if (short) return short.slice(0, 5).toUpperCase();
  return club.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join('');
}

/**
 * The club's website as a link. Clubs may type it without `https://` (the sign-up form allows
 * `example.org`), so that gets `https://`; anything else that isn't a web address is no link.
 * @param {string | null | undefined} website
 */
export function websiteUrl(website) {
  const url = (website ?? '').trim();
  if (/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) return url;
  if (/^[^\s/:]+\.[^\s/:]+(\/\S*)?$/.test(url)) return `https://${url}`;
  return '';
}

/**
 * How long ago, for "updated 12 s ago": seconds, minutes, hours, else nothing (the date shows).
 * @param {number} then Milliseconds.
 * @param {number} now Milliseconds.
 */
export function agoText(then, now) {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return '';
}
