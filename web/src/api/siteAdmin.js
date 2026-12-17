// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, patch, post } from './client.js';

// Site admin (L9), on the platform host.

/**
 * @typedef {object} NightlyRun
 * @property {number} startedAt
 * @property {number} finishedAt
 * @property {string | null} copyKey
 * @property {number | null} copyBytes
 * @property {string[]} problems
 */

/**
 * The site admin's Overview (L23).
 * @typedef {object} SiteOverview
 * @property {{ approvals: number, photoReports: number, clubsWithoutAdmin: { slug: string, name: string }[], unclaimedOldBackups: number }} todo
 * @property {{ active: number, pending: number, unclaimed: number, suspended: number }} clubs
 * @property {{ total: number, confirmed: number, siteAdmins: number, disabled: number, oldSiteWaiting: number }} accounts
 * @property {{ events: number, backupBytes: number, photoBytes: number, photoBackupBytes: number }} data
 * @property {{ version: string, node: string, uptimeSec: number, schemaVersion: number | null, dbBytes: number | null, walBytes: number | null, diskFreeBytes: number | null, mail: string, storage: string, photos: boolean, nightly: boolean, lastNightly: NightlyRun | null, lastCopy: NightlyRun | null }} server
 */

/** @returns {Promise<SiteOverview>} */
export const fetchSiteOverview = () => get('/admin/overview');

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
