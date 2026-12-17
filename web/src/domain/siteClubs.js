// SPDX-License-Identifier: AGPL-3.0-only

// The site admin's Clubs tab (L25): which clubs each tab shows.

/** @typedef {import('../api/siteAdmin.js').SiteClub} SiteClub */

/** The tabs, in the order the page shows them. */
export const CLUB_FILTERS = /** @type {const} */ ([
  { id: 'active', label: 'Active' },
  { id: 'waiting', label: 'Waiting for approval' },
  { id: 'unclaimed', label: 'Unclaimed (old site)' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'all', label: 'All' },
]);

/** @typedef {(typeof CLUB_FILTERS)[number]['id']} ClubFilter */

/** @type {Record<ClubFilter, (c: SiteClub) => boolean>} */
const MATCHES = {
  active: (c) => c.status === 'active',
  // An imported club also waits as 'pending', but for someone to claim it, not for approval.
  waiting: (c) => c.status === 'pending' && !c.unclaimed,
  unclaimed: (c) => c.unclaimed,
  suspended: (c) => c.status === 'suspended',
  all: () => true,
};

/**
 * The clubs a tab and a search show.
 * @param {SiteClub[]} clubs
 * @param {ClubFilter} filter
 * @param {string} [search] Part of a name, short name or address.
 */
export function filterClubs(clubs, filter, search = '') {
  const match = MATCHES[filter] ?? MATCHES.all;
  const s = search.trim().toLowerCase();
  return clubs.filter(
    (c) => match(c) && (!s || `${c.name} ${c.shortName} ${c.slug}`.toLowerCase().includes(s)),
  );
}

/**
 * How many clubs each tab shows.
 * @param {SiteClub[]} clubs
 * @returns {Record<ClubFilter, number>}
 */
export function countClubs(clubs) {
  return /** @type {Record<ClubFilter, number>} */ (
    Object.fromEntries(CLUB_FILTERS.map((f) => [f.id, clubs.filter(MATCHES[f.id]).length]))
  );
}

/**
 * The state a club is in, in words.
 * @param {{ status: string, unclaimed: boolean }} c
 */
export function clubState(c) {
  if (c.unclaimed) return 'unclaimed, from the old site';
  if (c.status === 'pending') return 'waiting for approval';
  return c.status;
}
