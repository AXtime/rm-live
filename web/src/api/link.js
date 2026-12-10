// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, post } from './client.js';

/**
 * Connecting RM to a club (L12, L13).
 * @typedef {{ clubName?: string, shortName?: string, contactName?: string, contactEmail?: string }} Prefill
 * @typedef {{ name: string, slug: string, url: string }} LinkedClub
 * @typedef {object} Pairing
 * @property {string} code
 * @property {{ name: string, rmVersion: string }} install
 * @property {number} startedAt
 * @property {number} expiresAt
 * @property {'waiting' | 'review' | 'linked' | 'delivered' | 'cancelled' | 'expired'} status
 * @property {LinkedClub | null} club
 * @property {Prefill} prefill
 * @property {{ slug: string, name: string } | null} oldClub
 * @property {{ slug: string, name: string, status: 'pending' | 'active' }[]} clubs
 * @typedef {{ id: number, name: string, rmVersion: string, connectedAt: number, lastSeenAt: number | null }} Install
 */

/**
 * What a logged-out visitor sees of a waiting pairing, to fill in sign-up and login.
 * @param {string} code
 * @returns {Promise<{ install: { name: string }, clubName: string, contact: { name: string, email: string }, expiresAt: number }>}
 */
export const previewPairing = (code) => get(`/link/${encodeURIComponent(code)}/preview`);

/**
 * The pairing code in a `next` path that leads back to connecting RM, if it is one.
 * @param {unknown} next
 */
export function linkCodeOf(next) {
  const match = typeof next === 'string' ? /^\/link\/([A-Za-z0-9-]{4,20})$/.exec(next) : null;
  return match ? match[1] : '';
}

/** @param {string} code @returns {Promise<Pairing>} */
export const fetchPairing = (code) => get(`/link/${encodeURIComponent(code)}`);

/**
 * @param {string} code
 * @param {{ club: string, timeZone?: string }} body
 * @returns {Promise<{ status: 'linked' | 'review', club: LinkedClub, old: { status: string, backups: number } | null }>}
 */
export const approvePairing = (code, body) =>
  post(`/link/${encodeURIComponent(code)}/approve`, body);

/** @param {string} code */
export const cancelPairing = (code) => post(`/link/${encodeURIComponent(code)}/cancel`);

// --- On a club's host ---

/** @returns {Promise<{ code: string, expiresAt: number }>} */
export const makeConnectCode = () => post('/club/link-codes');

/** @returns {Promise<{ installs: Install[] }>} */
export const fetchInstalls = () => get('/club/installs');

/** @param {number} id */
export const removeInstall = (id) => del(`/club/installs/${id}`);
