// SPDX-License-Identifier: AGPL-3.0-only
import { get, post } from './client.js';

/**
 * @typedef {object} EventSummary
 * @property {string} pathId
 * @property {string} name
 * @property {string} date YYYY-MM-DD
 * @property {string} seasonName
 * @property {number} eventNumber
 * @property {string} locationName
 * @property {number} updatedAt
 * @property {number} entries How many drivers.
 * @property {{ firstName: string, lastName: string, carNumber: string, className: string,
 *   ms: number } | null} topTime Top time of the day, once RM has one.
 * @property {import('../domain/combined.js').MultiDay | null} multiDay The multi-day event this
 *   is a day of (L22), else null.
 * @property {{ firstName: string, lastName: string, carNumber: string, className: string,
 *   ms: number } | null} combinedTop Day 2 or later: who leads the combined results.
 */

/**
 * This club's events, newest first.
 * @param {number} [limit]
 * @returns {Promise<{ events: EventSummary[] }>}
 */
export const listEvents = (limit = 50) => get(`/events?limit=${limit}`);

/**
 * A season of the club's events: how many, and the dates of its first and last.
 * @typedef {{ season: string, events: number, firstDate: string, lastDate: string }} EventSeason
 */

/**
 * Every season of the club's events, the one with the latest event first.
 * @returns {Promise<{ seasons: EventSeason[] }>}
 */
export const listEventSeasons = () => get('/events/seasons');

/**
 * One season's events (by `EventSeason.season`), newest first.
 * @param {string} season
 * @returns {Promise<{ events: EventSummary[] }>}
 */
export const listSeasonEvents = (season) => get(`/events?season=${encodeURIComponent(season)}`);

/**
 * One event, whole (docs/public-api.md).
 * @param {string} pathId
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ event: Record<string, any>, seq: number, participants: any[], runs: any[], stats: any, notBack?: any[] }>}
 */
export const getEvent = (pathId, options) => get(`/events/${encodeURIComponent(pathId)}`, options);

/**
 * A photo of an event (L19): from RM, approved there, not hidden by the club.
 * @typedef {object} EventPhoto
 * @property {number} id RM's photo id.
 * @property {'event' | 'vehicle'} kind A photo of the event, or an entry's car photo.
 * @property {string} url The display copy (up to 2048 px).
 * @property {string} thumbUrl The thumbnail (480 px).
 * @property {number} width
 * @property {number} height
 * @property {string} caption
 * @property {string} credit
 * @property {number | null} takenAt
 * @property {number[]} participantIds The entries (cars) in it.
 */

/**
 * An event's photos, newest first.
 * @param {string} pathId
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ items: EventPhoto[] }>}
 */
export const getEventPhotos = (pathId, options) =>
  get(`/events/${encodeURIComponent(pathId)}/photos`, options);

/**
 * A recent photo for the club home (L20).
 * @typedef {object} RecentPhoto
 * @property {number} id
 * @property {string} pathId The event it is from.
 * @property {string} eventName
 * @property {string} thumbUrl
 * @property {number} width
 * @property {number} height
 * @property {string} caption
 */

/**
 * The club's newest photos, from the events its pages show.
 * @param {number} [limit] 1 to 24.
 * @returns {Promise<{ items: RecentPhoto[] }>}
 */
export const getRecentPhotos = (limit = 12) => get(`/photos/recent?limit=${limit}`);

/**
 * Report a photo to the club's Admins (L20).
 * @param {string} pathId
 * @param {number} id
 * @param {{ reason: 'me' | 'inappropriate' | 'other', note: string }} report
 */
export const reportPhoto = (pathId, id, report) =>
  post(`/events/${encodeURIComponent(pathId)}/photos/${id}/report`, report);
