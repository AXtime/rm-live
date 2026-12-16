// SPDX-License-Identifier: AGPL-3.0-only
import { del, get } from './client.js';

/**
 * A timer capture sent from RM's timer test (L33).
 * @typedef {object} CaptureItem
 * @property {string} receipt
 * @property {'guided' | 'event-day' | 'live'} mode
 * @property {string} timer
 * @property {string} clubName
 * @property {string} note
 * @property {string} rmVersion
 * @property {string[]} files
 * @property {number} size
 * @property {number} receivedAt
 * @property {number | null} downloadedAt
 */

/**
 * Every capture, newest first (site admin).
 * @returns {Promise<{ items: CaptureItem[], usage: { count: number, bytes: number }, limits: { count: number, bytes: number } }>}
 */
export const listCaptures = () => get('/admin/captures');

/** @param {string} receipt */
export const deleteCapture = (receipt) => del(`/admin/captures/${encodeURIComponent(receipt)}`);

/** Where a capture's zip downloads from (the browser sends the login cookie). @param {string} receipt */
export const captureFileUrl = (receipt) =>
  `/api/v1/admin/captures/${encodeURIComponent(receipt)}/file`;
