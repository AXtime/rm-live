// SPDX-License-Identifier: AGPL-3.0-only

// The header's "My clubs" menu: which clubs it lists and where each one leads.

/**
 * One row of the menu.
 * - `site`: an active club; the row links to its site (`<slug>.axti.me`).
 * - `claim`: from the old site and waiting for this person to bring it back (/claim).
 * - `pending`: registered and waiting for a site admin's approval; it has no site yet.
 * - `suspended`: turned off by a site admin.
 * - `asked`: this person asked the club's Admins to let them rejoin (L11); not a member yet.
 * @typedef {object} MenuEntry
 * @property {string} key
 * @property {string} slug
 * @property {string} name
 * @property {'site' | 'claim' | 'pending' | 'suspended' | 'asked'} kind
 * @property {string} note Role or state, shown under the name.
 * @property {string | null} href Where the row leads; null when it leads nowhere.
 * @property {boolean} current The club whose site this page is on.
 */

const ROLE = { admin: 'Admin', manager: 'Manager', member: 'Member' };

/**
 * @param {object} input
 * @param {import('../api/clubs.js').MyClub[]} input.clubs From `GET /my/clubs`, sorted by name.
 * @param {import('../api/clubs.js').RejoinClub[]} [input.rejoins] From `GET /clubs/rejoin`.
 * @param {string | null} input.currentSlug The club whose site this is, or null on the platform.
 * @param {string} input.claimHref The platform's /claim page (a full URL on a club's site).
 * @returns {MenuEntry[]}
 */
export function myClubsMenu({ clubs, rejoins = [], currentSlug, claimHref }) {
  /** @type {MenuEntry[]} */
  const entries = clubs.map((club) => {
    const role = ROLE[club.role] ?? club.role;
    const base = { key: `club-${club.id}`, slug: club.slug, name: club.name };
    if (club.unclaimed) {
      // Only an old Admin can claim; anyone else waits for them.
      return club.role === 'admin'
        ? {
            ...base,
            kind: 'claim',
            note: 'From the old site: bring it back',
            href: `${claimHref}?slug=${encodeURIComponent(club.slug)}`,
            current: false,
          }
        : {
            ...base,
            kind: 'pending',
            note: `${role} · not claimed yet`,
            href: null,
            current: false,
          };
    }
    if (club.status === 'pending') {
      return {
        ...base,
        kind: 'pending',
        note: `${role} · waiting for approval`,
        href: null,
        current: false,
      };
    }
    if (club.status === 'suspended') {
      return {
        ...base,
        kind: 'suspended',
        note: `${role} · turned off`,
        href: null,
        current: false,
      };
    }
    return {
      ...base,
      kind: 'site',
      note: role,
      href: club.url,
      current: club.slug === currentSlug,
    };
  });
  const member = new Set(clubs.map((c) => c.slug));
  for (const club of rejoins) {
    if (!club.asked || member.has(club.slug)) continue;
    entries.push({
      key: `rejoin-${club.slug}`,
      slug: club.slug,
      name: club.name,
      kind: 'asked',
      note: 'Asked to rejoin · waiting for its Admins',
      href: club.url,
      current: club.slug === currentSlug,
    });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Where a carried-over login lands on a club's site: a path on that site from the handoff link's
 * `next`, or the club's admin page. Never another site (`//host`, `/\host`) or a non-path.
 * @param {unknown} next
 * @returns {string}
 */
export function handoffLanding(next) {
  if (typeof next !== 'string' || !next.startsWith('/')) return '/admin';
  if (next.startsWith('//') || next.startsWith('/\\')) return '/admin';
  return next;
}
