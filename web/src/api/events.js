// SPDX-License-Identifier: AGPL-3.0-only
import { get } from './client.js';

/**
 * @typedef {object} EventSummary
 * @property {string} pathId
 * @property {string} name
 * @property {string} date YYYY-MM-DD
 * @property {string} seasonName
 * @property {number} eventNumber
 * @property {string} locationName
 * @property {number} updatedAt
 */

/**
 * This club's events, newest first.
 * @param {number} [limit]
 * @returns {Promise<{ events: EventSummary[] }>}
 */
export const listEvents = (limit = 50) => get(`/events?limit=${limit}`);

/**
 * One event, whole (docs/public-api.md).
 * @param {string} pathId
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ event: Record<string, any>, seq: number, participants: any[], runs: any[], stats: any }>}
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
