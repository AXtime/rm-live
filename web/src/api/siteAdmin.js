// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, patch, post } from './client.js';

// Site admin (L9), on the platform host.

/**
 * @typedef {object} SiteClub
 * @property {number} id
 * @property {string} slug
 * @property {string} name
 * @property {string} shortName
 * @property {'pending' | 'active' | 'suspended'} status
 * @property {string | null} rmVersion The RM version that last sent to the club.
 * @property {number | null} rmSeenAt
 * @property {number} people
 * @property {number} events
 * @property {number} reports
 * @property {number} backups
 * @property {number} backupBytes
 * @property {number} createdAt
 * @property {string} adminUrl
 */

/** @returns {Promise<{ clubs: SiteClub[] }>} */
export const fetchSiteClubs = () => get('/admin/clubs');

/** @param {string} slug @param {'active' | 'suspended'} status */
export const setClubStatus = (slug, status) =>
  patch(`/admin/clubs/${encodeURIComponent(slug)}`, { status });

/** @param {string} slug @param {string} into @param {string} confirm */
export const mergeClub = (slug, into, confirm) =>
  post(`/admin/clubs/${encodeURIComponent(slug)}/merge`, { into, confirm });

/** @param {string} slug @param {string} confirm */
export const deleteClub = (slug, confirm) =>
  del(`/admin/clubs/${encodeURIComponent(slug)}`, { confirm });

/**
 * @typedef {object} SiteUser
 * @property {number} id
 * @property {string} email
 * @property {string} name
 * @property {number | null} emailVerifiedAt
 * @property {boolean} isSiteAdmin
 * @property {boolean} disabled
 * @property {number | null} lastLoginAt
 * @property {number} createdAt
 * @property {{ slug: string, role: string }[]} clubs
 */

/** @returns {Promise<{ users: SiteUser[] }>} */
export const fetchSiteUsers = () => get('/admin/users');

/** @param {number} id @param {{ disabled?: boolean, siteAdmin?: boolean }} change */
export const changeUser = (id, change) => patch(`/admin/users/${id}`, change);

/**
 * @typedef {object} SiteAuditEntry
 * @property {number} id
 * @property {string | null} clubSlug
 * @property {string | null} userName
 * @property {string} action
 * @property {Record<string, any>} detail
 * @property {string | null} ip
 * @property {number} createdAt
 */

/** @param {number} [before] @returns {Promise<{ entries: SiteAuditEntry[] }>} */
export const fetchSiteAudit = (before) =>
  get(before ? `/admin/audit?before=${before}` : '/admin/audit');

/** @param {{ subject: string, text: string }} a @returns {Promise<{ recipients: number, sent: number }>} */
export const sendAnnouncement = (a) => post('/admin/announcements', a);

/** @param {string} token */
export const unsubscribe = (token) => post('/unsubscribe', { token });
