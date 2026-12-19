// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, patch, post, put } from './client.js';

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
 * Move the club to a new web address (L25). Answers with where its admin page is now.
 * @param {string} slug @returns {Promise<{ club: ClubDetails, url: string }>}
 */
export const changeAddress = (slug) => put('/club/address', { slug });

/**
 * @typedef {object} AdminEvent
 * @property {string} pathId
 * @property {string} name
 * @property {string} date
 * @property {'rm3' | 'rm2'} source
 * @property {boolean} hidden
 * @property {boolean} shown The public sees it (not hidden, and an old-site event only once old results are shown).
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

/**
 * @typedef {object} PhotoEvent An event with photos, for the Photos card (L20).
 * @property {string} pathId
 * @property {string} name
 * @property {string} date
 * @property {number} photos
 * @property {number} hidden
 */

/**
 * @typedef {object} PhotoReport A viewer's report waiting for an Admin or Manager.
 * @property {number} id
 * @property {string} pathId
 * @property {string} eventName
 * @property {string} eventDate
 * @property {number} photoId
 * @property {string} sha256
 * @property {'me' | 'inappropriate' | 'other'} reason
 * @property {string} note
 * @property {number} createdAt
 * @property {string | null} thumbUrl
 */

/**
 * @typedef {object} AdminPhoto One photo of an event, hidden or not.
 * @property {number} id
 * @property {string} sha256
 * @property {'event' | 'vehicle'} kind
 * @property {string | null} url
 * @property {string | null} thumbUrl
 * @property {string} caption
 * @property {string} credit
 * @property {boolean} hidden
 * @property {number} reports
 */

/**
 * @returns {Promise<{ enabled: boolean, usage: { bytes: number, quotaBytes: number },
 *   backups: { count: number, bytes: number, quotaBytes: number } | null,
 *   events: PhotoEvent[], reports: PhotoReport[] }>}
 */
export const fetchPhotoAdmin = () => get('/club/photos');

/** @param {string} pathId @returns {Promise<{ photos: AdminPhoto[] }>} */
export const fetchEventPhotosAdmin = (pathId) =>
  get(`/club/photos/events/${encodeURIComponent(pathId)}`);

/** @param {string} sha256 @param {boolean} hidden */
export const setPhotoHidden = (sha256, hidden) => patch(`/club/photos/${sha256}`, { hidden });

/** @param {string} sha256 */
export const deletePhoto = (sha256) => del(`/club/photos/${sha256}`);

/** @param {string} pathId @returns {Promise<{ ok: true, deleted: number }>} */
export const deleteEventPhotos = (pathId) =>
  del(`/club/events/${encodeURIComponent(pathId)}/photos`);

/** @param {number} id */
export const dismissPhotoReport = (id) => post(`/club/photo-reports/${id}/dismiss`);
