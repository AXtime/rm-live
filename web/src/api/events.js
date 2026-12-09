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
