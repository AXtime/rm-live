// SPDX-License-Identifier: AGPL-3.0-only
import { isIP } from 'node:net';
import { PLATFORM_LABELS, RESERVED_SLUGS } from './reserved.js';

/**
 * What a request's host name points at.
 * - `platform`: the base domain, `live.` or `www.` (and IP addresses, for health checks from the
 *   proxy on the same machine).
 * - `club`: one label on the base domain that could be a club's slug.
 * - `invalid`: anything else: another domain, deeper names (`a.b.axti.me`), reserved names that
 *   are not the platform, malformed hosts.
 * @typedef {{ kind: 'platform' } | { kind: 'club', slug: string } | { kind: 'invalid' }} HostTarget
 */

/** A slug: 3 to 30 of a-z, 0-9 and single hyphens, not at either end. */
const SLUG = /^(?=.{3,30}$)[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Whether `slug` has the right shape for a club subdomain. Double hyphens are refused, which also
 * blocks punycode look-alikes (`xn--`).
 * @param {string} slug
 * @returns {boolean}
 */
export function isSlugShape(slug) {
  return SLUG.test(slug);
}

/**
 * Whether `slug` is one a club may take: the right shape and not reserved.
 * @param {string} slug
 * @returns {boolean}
 */
export function isAvailableShape(slug) {
  return isSlugShape(slug) && !RESERVED_SLUGS.has(slug);
}

/**
 * Work out what a Host header points at.
 * @param {string | undefined} host The Host header (may include a port).
 * @param {string} baseDomain For example `axti.me`, or `localhost` in development.
 * @returns {HostTarget}
 */
export function parseHost(host, baseDomain) {
  if (!host) return { kind: 'invalid' };
  const name = stripPort(host.trim().toLowerCase()).replace(/\.$/, '');
  if (name === '' || name.length > 253) return { kind: 'invalid' };
  if (isIP(name.replace(/^\[|\]$/g, '')) !== 0) return { kind: 'platform' };
  const base = baseDomain.toLowerCase();
  if (name === base) return { kind: 'platform' };
  if (!name.endsWith(`.${base}`)) return { kind: 'invalid' };
  const label = name.slice(0, -(base.length + 1));
  if (label.includes('.')) return { kind: 'invalid' };
  if (PLATFORM_LABELS.has(label)) return { kind: 'platform' };
  if (!isAvailableShape(label)) return { kind: 'invalid' };
  return { kind: 'club', slug: label };
}

/** @param {string} host */
function stripPort(host) {
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    return end === -1 ? host : host.slice(0, end + 1);
  }
  const colon = host.lastIndexOf(':');
  // A single colon is host:port; more than one is a bare IPv6 address.
  return colon !== -1 && host.indexOf(':') === colon ? host.slice(0, colon) : host;
}

/**
 * A club found by slug. Filled in from the clubs table in chunk L2; until then no slug matches.
 * @typedef {{
 *   id: number,
 *   slug: string,
 *   name: string,
 *   shortName?: string,
 *   website?: string | null,
 *   nationalBody?: string | null,
 *   timeZone?: string,
 * }} TenantClub
 */

/**
 * The tenant a request is for, set on `req.tenant` by `tenantFromHost`.
 * @typedef {{ kind: 'platform' }
 *   | { kind: 'club', club: TenantClub }
 *   | { kind: 'unknown-club', slug: string }} Tenant
 */

/**
 * Middleware that decides which site a request is for from its host name, before any route runs.
 * Club routes read the club from `req.tenant`, never from an id in the URL or body, so one
 * club's host can never show another club's data. Requests for any other host get a plain 404.
 *
 * @param {object} deps
 * @param {string} deps.baseDomain
 * @param {(slug: string) => TenantClub | null} deps.findClub
 * @returns {import('express').RequestHandler}
 */
export function tenantFromHost({ baseDomain, findClub }) {
  return (req, res, next) => {
    const target = parseHost(req.headers.host, baseDomain);
    if (target.kind === 'invalid') {
      res.status(404).set('X-Robots-Tag', 'noindex').type('text/plain').send('Not found\n');
      return;
    }
    if (target.kind === 'platform') {
      req.tenant = { kind: 'platform' };
    } else {
      const club = findClub(target.slug);
      req.tenant = club ? { kind: 'club', club } : { kind: 'unknown-club', slug: target.slug };
    }
    next();
  };
}
