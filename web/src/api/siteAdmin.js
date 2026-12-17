// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, patch, post, put } from './client.js';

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

/**
 * The Storage tab (L26).
 * @typedef {object} SiteStorage
 * @property {{ backups: number, backupBytes: number, photoBytes: number, photoBackupBytes: number }} totals
 * @property {{ photoBytes: number, photoBackupBytes: number | null }} quotas Per club.
 * @property {{ slug: string, name: string, status: string, unclaimed: boolean, backups: number, backupBytes: number, photoBytes: number, photoBackupBytes: number }[]} clubs
 * @property {{ keepDays: number, runs: { startedAt: number, finishedAt: number, copied: boolean, copyBytes: number | null, problems: string[] }[] }} copies
 * @property {{ count: number, oldestAt: number | null }} removals
 * @property {{ slug: string, name: string, unclaimed: boolean, oldResultsShown: boolean, importedEvents: number, hiddenEvents: number }[]} visibility
 */

/** @returns {Promise<SiteStorage>} */
export const fetchSiteStorage = () => get('/admin/storage');

/** @returns {Promise<{ removed: number, failed: number, waiting: number }>} */
export const retryRemovals = () => post('/admin/storage/removals/retry');

/** @returns {Promise<SiteOverview>} */
export const fetchSiteOverview = () => get('/admin/overview');

/**
 * @typedef {object} SiteClub
 * @property {number} id
 * @property {string} slug
 * @property {string} name
 * @property {string} shortName
 * @property {'pending' | 'active' | 'suspended'} status
 * @property {boolean} unclaimed Brought from the old site and not claimed yet.
 * @property {boolean} oldResultsShown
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

/**
 * One club's page (L25).
 * @typedef {object} SiteClubDetail
 * @property {SiteClub & { website: string | null, nationalBody: string | null, timeZone: string }} club
 * @property {string | null} rmVersion
 * @property {number | null} rmSeenAt
 * @property {string[]} oldSlugs Addresses it had before; they redirect to the new one.
 * @property {number} events
 * @property {number} importedEvents
 * @property {{ name: string, date: string } | null} lastEvent
 * @property {number} reports
 * @property {number} backups
 * @property {number} backupBytes
 * @property {number} photoBytes
 * @property {number} photoBackupBytes
 * @property {string | null} createdByName
 * @property {boolean} oldSite
 * @property {{ userId: number, name: string, email: string, role: string, createdAt: number }[]} people
 * @property {{ id: number, kind: string, prefix: string, createdAt: number, lastUsedAt: number | null }[]} keys
 * @property {{ id: number, name: string, rmVersion: string, connectedAt: number, lastSeenAt: number | null }[]} computers
 * @property {{ id: number, userName: string | null, action: string, detail: Record<string, unknown>, createdAt: number }[]} history
 * @property {string} adminUrl
 */

/** @param {string} slug @returns {Promise<SiteClubDetail>} */
export const fetchSiteClub = (slug) => get(`/admin/clubs/${encodeURIComponent(slug)}`);

/** @param {string} slug @param {string} next @returns {Promise<{ club: SiteClub }>} */
export const changeClubAddress = (slug, next) =>
  put(`/admin/clubs/${encodeURIComponent(slug)}/address`, { slug: next });

/** @param {string} slug @param {boolean} shown */
export const setClubOldResults = (slug, shown) =>
  patch(`/admin/clubs/${encodeURIComponent(slug)}/old-results`, { shown });

/**
 * One side of a merge (L25b).
 * @typedef {{ slug: string, name: string, status: string, unclaimed: boolean, people: number,
 *   events: number, reports: number, backups: number, backupBytes: number, photoBytes: number }} MergeSide
 */

/** @param {string} slug @param {string} into @returns {Promise<{ from: MergeSide, into: MergeSide }>} */
export const fetchMergePreview = (slug, into) =>
  get(`/admin/clubs/${encodeURIComponent(slug)}/merge-preview?into=${encodeURIComponent(into)}`);

/**
 * @typedef {{ slug: string, name: string, shortName: string, status: string, unclaimed: boolean }} ClubBrief
 * @returns {Promise<{ pairs: { a: ClubBrief, b: ClubBrief, kind: 'clear' | 'near', reason: string }[] }>}
 */
export const fetchClubDuplicates = () => get('/admin/club-duplicates');

/** @param {string} slug @param {string} email An Admin invitation, from the site admin. */
export const addClubAdmin = (slug, email) =>
  post(`/admin/clubs/${encodeURIComponent(slug)}/admins`, { email });

/** @param {string} slug @param {number} userId @param {boolean} [lastAdmin] */
export const removeClubPerson = (slug, userId, lastAdmin = false) =>
  del(`/admin/clubs/${encodeURIComponent(slug)}/people/${userId}`, { lastAdmin });

/** @param {string} slug @param {string} kind */
export const revokeClubKey = (slug, kind) =>
  del(`/admin/clubs/${encodeURIComponent(slug)}/keys/${encodeURIComponent(kind)}`);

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
 * @property {boolean} oldSite Brought over from the old site (L11).
 * @property {{ slug: string, role: string }[]} clubs
 */

/** @returns {Promise<{ users: SiteUser[] }>} */
export const fetchSiteUsers = () => get('/admin/users');

/**
 * One account's page (L24).
 * @typedef {object} SiteAccount
 * @property {SiteUser} user
 * @property {string | null} pendingEmail A new address waiting for its owner to confirm it.
 * @property {{ count: number, lastSeenAt: number | null }} sessions
 * @property {{ slug: string, name: string }[]} soleAdminOf Clubs it is the only Admin of.
 * @property {SiteAuditEntry[]} history
 */

/** @param {number} id @returns {Promise<SiteAccount>} */
export const fetchSiteAccount = (id) => get(`/admin/users/${id}`);

/** @param {number} id A password-reset link, emailed to the account's own address. */
export const sendResetLink = (id) => post(`/admin/users/${id}/reset-link`);

/** @param {number} id A new verification email, to the account's own address. */
export const resendVerification = (id) => post(`/admin/users/${id}/verification`);

/** @param {number} id */
export const signOutEverywhere = (id) => post(`/admin/users/${id}/sign-out`);

/** @param {number} id @param {string} email @returns {Promise<{ pendingEmail: string }>} */
export const changeAccountEmail = (id, email) => put(`/admin/users/${id}/email`, { email });

/** @param {number} id @param {string} confirm The account's address, typed again. */
export const deleteAccount = (id, confirm) => del(`/admin/users/${id}`, { confirm });

/** @param {number} id @param {{ disabled?: boolean, siteAdmin?: boolean }} change */
export const changeUser = (id, change) => patch(`/admin/users/${id}`, change);

/**
 * @typedef {object} SiteAuditEntry
 * @property {number} id
 * @property {string | null} clubSlug
 * @property {number | null} userId Who did it, when it was an account.
 * @property {string | null} userName
 * @property {string} action
 * @property {Record<string, any>} detail
 * @property {string | null} ip
 * @property {number} createdAt
 */

/**
 * Filters for the whole history (L27). Dates are YYYY-MM-DD (UTC), both included.
 * @typedef {{ club?: string, account?: number, group?: string, from?: string, to?: string }} AuditFilter
 */

/** @param {number} [before] @param {AuditFilter} [filter] @returns {Promise<{ entries: SiteAuditEntry[] }>} */
export function fetchSiteAudit(before, filter = {}) {
  const q = new URLSearchParams();
  if (before) q.set('before', String(before));
  for (const [k, value] of Object.entries(filter)) {
    if (value !== undefined && value !== '') q.set(k, String(value));
  }
  const s = q.toString();
  return get(s ? `/admin/audit?${s}` : '/admin/audit');
}

/**
 * The Mail tab (L27).
 * @typedef {object} SiteMail
 * @property {'log' | 'memory' | 'ses'} transport
 * @property {{ account: { productionAccess: boolean, sendingEnabled: boolean, max24HourSend: number | null, sentLast24Hours: number | null, maxSendRate: number | null, enforcementStatus: string | null } | null, error: string | null } | null} ses
 * @property {number} keepDays
 * @property {{ kind: string, sent: number, failed: number, lastAt: number, lastError: string | null }[]} byKind
 * @property {{ day: string, sent: number, failed: number }[]} byDay
 */

/** @returns {Promise<SiteMail>} */
export const fetchSiteMail = () => get('/admin/mail');

/** @param {{ subject: string, text: string }} a @returns {Promise<{ recipients: number, sent: number }>} */
export const sendAnnouncement = (a) => post('/admin/announcements', a);

/** @param {string} token */
export const unsubscribe = (token) => post('/unsubscribe', { token });
