// SPDX-License-Identifier: AGPL-3.0-only
import { get } from './client.js';

/**
 * @typedef {object} StandingsSeason
 * @property {string} name
 * @property {number} classMaxEvents
 * @property {number} paxMaxEvents
 * @property {number} eventsToQualify
 * @typedef {{ date: string, name: string, eventNumber: number, url: string | null }} StandingsEvent
 * @typedef {import('../domain/standings.js').StandingsEntry} StandingsEntry
 * @typedef {{
 *   year: number,
 *   season: StandingsSeason,
 *   events: StandingsEvent[],
 *   boards: Record<import('../domain/standings.js').BoardName, StandingsEntry[]>,
 *   updatedAt: number,
 * }} SeasonStandings
 */

/** The club's seasons with standings, newest first. @returns {Promise<{ seasons: { year: number, name: string, updatedAt: number }[] }>} */
export const listSeasons = () => get('/standings');

/** @param {number} year @returns {Promise<SeasonStandings>} */
export const getStandings = (year) => get(`/standings/${year}`);
