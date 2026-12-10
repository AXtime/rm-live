// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, patch, post } from './client.js';

// The club admin page (L8): details, events and posted reports.

/**
 * @typedef {object} ClubDetails
 * @property {string} slug
 * @property {string} name
 * @property {string} shortName
 * @property {string | null} website
 * @property {string | null} nationalBody
 * @property {string} timeZone
 */

/** @returns {Promise<{ club: ClubDetails }>} */
export const fetchDetails = () => get('/club/details');

/** @param {Omit<ClubDetails, 'slug'>} d @returns {Promise<{ club: ClubDetails }>} */
export const saveDetails = (d) => patch('/club/details', d);

/**
 * @typedef {object} AdminEvent
 * @property {string} pathId
 * @property {string} name
 * @property {string} date
 * @property {'rm3' | 'rm2'} source
 * @property {boolean} hidden
 * @property {boolean} resyncRequested
 * @property {number} updatedAt
 */

/** Every event, hidden ones too. @returns {Promise<{ events: AdminEvent[] }>} */
export const fetchAdminEvents = () => get('/club/events');

/** @param {string} pathId @param {boolean} hidden */
export const setEventHidden = (pathId, hidden) =>
  patch(`/club/events/${encodeURIComponent(pathId)}`, { hidden });

/** @param {string} pathId */
export const resyncEvent = (pathId) => post(`/club/events/${encodeURIComponent(pathId)}/resync`);

/** @param {string} pathId */
export const deleteEvent = (pathId) => del(`/club/events/${encodeURIComponent(pathId)}`);

/**
 * @typedef {object} AdminReport
 * @property {string} id
 * @property {string} name
 * @property {string} season
 * @property {number} eventNumber
 * @property {string} eventDate
 * @property {number} size
 * @property {number} updatedAt
 */

/** @returns {Promise<{ reports: AdminReport[] }>} */
export const fetchAdminReports = () => get('/club/reports');

/** @param {string} id */
export const deleteReport = (id) => del(`/club/reports/${encodeURIComponent(id)}`);

/** @typedef {{ events: number, reports: number, shown: boolean }} OldResults */

/** What the club brought from the old site (L11). @returns {Promise<OldResults>} */
export const fetchOldResults = () => get('/club/old-results');

/** @param {boolean} shown @returns {Promise<OldResults>} */
export const setOldResultsShown = (shown) => patch('/club/old-results', { shown });
