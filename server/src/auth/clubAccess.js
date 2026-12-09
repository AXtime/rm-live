// SPDX-License-Identifier: AGPL-3.0-only
import { HttpError } from '../api/errors.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { mustAuth } from './middleware.js';

/** What each role may do, lowest first. A site admin acts as an Admin of every club. */
const RANK = { member: 0, manager: 1, admin: 2 };

/**
 * @typedef {object} ClubAccess
 * @property {import('../tenant/host.js').TenantClub} club From the host name, never the request.
 * @property {import('./middleware.js').Auth} auth
 * @property {import('../db/repos/memberships.js').Role | null} role The user's own role, if any.
 * @property {boolean} asSiteAdmin Allowed only because the user is a site admin.
 */

/**
 * The club this request's host belongs to, or 404 on the platform or an unknown club.
 * @param {import('express').Request} req
 * @returns {import('../tenant/host.js').TenantClub}
 */
export function tenantClub(req) {
  if (req.tenant?.kind !== 'club') throw new HttpError('not_found', 'No such API endpoint');
  return req.tenant.club;
}

/**
 * 404 unless this request came to the platform host.
 * @param {import('express').Request} req
 */
export function mustBePlatform(req) {
  if (req.tenant?.kind !== 'platform') throw new HttpError('not_found', 'No such API endpoint');
}

/**
 * Check that the logged-in, verified user has at least `minRole` in the host's club.
 * 401 when not logged in, 403 when unverified or without the role.
 * @param {import('../db/sqlite.js').Db} db
 * @param {import('express').Request} req
 * @param {'manager' | 'admin'} minRole
 * @returns {ClubAccess}
 */
export function requireClubRole(db, req, minRole) {
  const club = tenantClub(req);
  const auth = mustAuth(req);
  if (auth.user.emailVerifiedAt == null) {
    throw new HttpError('forbidden', 'Please verify your email address first');
  }
  const role = membershipsRepo(db).roleOf(club.id, auth.user.id);
  if (role && RANK[role] >= RANK[minRole]) return { club, auth, role, asSiteAdmin: false };
  if (auth.user.isSiteAdmin) return { club, auth, role, asSiteAdmin: true };
  throw new HttpError('forbidden', 'You do not have permission to do that');
}
