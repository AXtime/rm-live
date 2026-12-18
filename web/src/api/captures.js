// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, post } from './client.js';

/**
 * A timer capture sent from RM's timer test (L33).
 * @typedef {object} CaptureItem
 * @property {string} receipt
 * @property {'guided' | 'event-day' | 'live' | 'recording'} mode
 * @property {string} timer
 * @property {number | null} clubId
 * @property {{ id: number, slug: string, name: string, blocked: boolean } | null} club The club
 *   whose key sent it (none for captures from before keys were needed, or a deleted club)
 * @property {string} clubName
 * @property {string} note
 * @property {string} rmVersion
 * @property {string[]} files
 * @property {number} size
 * @property {number} receivedAt
 * @property {number | null} downloadedAt
 */

/**
 * A club a site admin stopped from sending captures.
 * @typedef {{ clubId: number, slug: string, name: string, blockedAt: number }} CaptureBlock
 */

/**
 * Every capture, newest first (site admin).
 * @returns {Promise<{ items: CaptureItem[], blocked: CaptureBlock[], usage: { count: number, bytes: number }, limits: { count: number, bytes: number } }>}
 */
export const listCaptures = () => get('/admin/captures');

/** @param {string} receipt */
export const deleteCapture = (receipt) => del(`/admin/captures/${encodeURIComponent(receipt)}`);

/** Where a capture's zip downloads from (the browser sends the login cookie). @param {string} receipt */
export const captureFileUrl = (receipt) =>
  `/api/v1/admin/captures/${encodeURIComponent(receipt)}/file`;

/**
 * Stop a club sending captures, or let it again (site admin).
 * @param {number} clubId
 * @param {boolean} blocked
 * @returns {Promise<{ blocked: CaptureBlock[] }>}
 */
export const setCaptureBlock = (clubId, blocked) =>
  post('/admin/captures/blocks', { clubId, blocked });
