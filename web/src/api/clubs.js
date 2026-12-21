// SPDX-License-Identifier: AGPL-3.0-only
import { humanCheckOptions } from './auth.js';
import { del, get, patch, post } from './client.js';

/**
 * @typedef {'admin' | 'manager' | 'member'} Role
 * @typedef {{ id: number, slug: string, name: string, status: 'pending' | 'active' | 'suspended', unclaimed?: boolean, role: Role, url: string }} MyClub
 * @typedef {{ slug: string, available: boolean, reason: string | null, suggestions: string[] }} SlugCheck
 * @typedef {{ name: string, shortName: string, slug: string, website: string | null, nationalBody: string | null, timeZone: string, confirmDifferent?: boolean }} NewClub
 * @typedef {{ userId: number, name: string, email: string, role: Role, since: number }} Person
 * @typedef {{ id: number, email: string, role: 'admin' | 'manager', createdAt: number, expiresAt: number }} Invitation
 * @typedef {{ id: number, userName: string | null, action: string, detail: Record<string, any>, createdAt: number }} AuditEntry
 * @typedef {{ userId: number, name: string, email: string, oldRole: Role, askedAt: number }} RejoinAsk
 * @typedef {{ slug: string, name: string, role: Role, asked: boolean, url: string }} RejoinClub
 */

// --- Platform ---

/** @returns {Promise<{ clubs: MyClub[] }>} */
export const fetchMyClubs = () => get('/my/clubs');

/**
 * @param {{ slug: string, name?: string, shortName?: string }} q
 * @param {AbortSignal} [signal]
 * @returns {Promise<SlugCheck>}
 */
export function checkSlug({ slug, name = '', shortName = '' }, signal) {
  const query = new URLSearchParams({ slug, name, shortName });
  return get(`/clubs/slug-check?${query}`, { signal });
}

/** @param {NewClub} body @returns {Promise<{ club: MyClub, key: string | null }>} */
export const registerClub = (body) => post('/clubs', body);

/**
 * @typedef {{ slug: string } | { key: string }} ClaimWhich
 * @typedef {{ timeZone: string, address?: string, showOldResults?: boolean }} ClaimChoices
 * @typedef {{ club: { slug: string, name: string, url: string }, events: number, reports: number, backups: number }} ClaimCheck
 */

/**
 * What claiming a club from the old site brings back, before claiming it.
 * @param {ClaimWhich} body
 * @returns {Promise<ClaimCheck>}
 */
export const checkClaim = (body) => post('/clubs/claim/check', body);

/**
 * Claim a club from the old live.axti.me (L11): one the person was an Admin of, or with its old
 * RM 2.3 cloud key. It can take a new address and show its old results at once.
 * @param {ClaimWhich & ClaimChoices} body
 * @returns {Promise<{ club: MyClub, key: string, oldResultsShown: boolean }>}
 */
export const claimClub = (body) => post('/clubs/claim', body);

/**
 * Clubs this person ran on the old site that someone else already brought back (L11).
 * @returns {Promise<{ clubs: RejoinClub[] }>}
 */
export const fetchRejoins = () => get('/clubs/rejoin');

/** Ask a club's Admins to let you rejoin it. @param {string} slug @returns {Promise<{ asked: true }>} */
export const askToRejoin = (slug) => post('/clubs/rejoin', { slug });

/** @param {string} slug @returns {Promise<{ url: string }>} */
export const startHandoff = (slug) => post('/auth/handoff', { slug });

/** @returns {Promise<{ approvals: any[] }>} */
export const fetchApprovals = () => get('/admin/approvals');

/** @param {number} id @param {'approved' | 'rejected'} decision */
export const decideApproval = (id, decision) => post(`/admin/approvals/${id}`, { decision });

// --- On a club's host ---

/** @param {string} token @returns {Promise<import('./auth.js').Me>} */
export const redeemHandoff = (token) => post('/auth/handoff/redeem', { token });

/** @returns {Promise<{ club: { id: number, slug: string, name: string }, role: Role | null, isSiteAdmin: boolean }>} */
export const fetchMembership = () => get('/club/membership');

/** @returns {Promise<{ people: Person[], invitations: Invitation[], rejoins: RejoinAsk[] }>} */
export const fetchPeople = () => get('/club/people');

/** @param {number} userId @param {'admin' | 'manager'} role */
export const changeRole = (userId, role) => patch(`/club/people/${userId}`, { role });

/** @param {number} userId */
export const removePerson = (userId) => del(`/club/people/${userId}`);

/** @param {{ email: string, role: 'admin' | 'manager' }} body @returns {Promise<{ invitation: Invitation }>} */
export const invite = (body) => post('/club/invitations', body);

/** Let someone from the old site rejoin. @param {number} userId @param {'admin' | 'manager'} role */
export const letRejoin = (userId, role) => post(`/club/rejoins/${userId}`, { role });

/** @param {number} userId */
export const declineRejoin = (userId) => del(`/club/rejoins/${userId}`);

/** @param {number} id */
export const withdrawInvitation = (id) => del(`/club/invitations/${id}`);

/**
 * @param {string} token
 * @returns {Promise<{ clubName: string, email: string, role: Role, expiresAt: number, hasAccount: boolean, loggedInAs: string | null }>}
 */
export const previewInvitation = (token) => post('/club/invitations/preview', { token });

/** @param {string} token @returns {Promise<{ role: Role }>} */
export const acceptInvitation = (token) => post('/club/invitations/accept', { token });

/**
 * @param {{ token: string, name: string, password: string }} body
 * @param {string} [humanToken] A Turnstile answer (components/HumanCheck.vue).
 * @returns {Promise<import('./auth.js').Me>}
 */
export const acceptInvitationAsNew = (body, humanToken) =>
  post('/club/invitations/accept-new', body, humanCheckOptions(humanToken));

/** @returns {Promise<{ key: { prefix: string, createdAt: number, lastUsedAt: number | null } | null }>} */
export const fetchKey = () => get('/club/key');

/** @returns {Promise<{ key: string, prefix: string, createdAt: number }>} */
export const makeKey = () => post('/club/key');

/** The club's RM 2.3 key, kept apart from the RM 3 key. @returns {Promise<{ key: { prefix: string, createdAt: number, lastUsedAt: number | null } | null }>} */
export const fetchRm2Key = () => get('/club/rm2-key');

/** @returns {Promise<{ key: string, prefix: string, createdAt: number }>} */
export const makeRm2Key = () => post('/club/rm2-key');

/** @returns {Promise<{ entries: AuditEntry[] }>} */
export const fetchAudit = () => get('/club/audit');
