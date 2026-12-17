// SPDX-License-Identifier: AGPL-3.0-only
import { clubsRepo } from '../db/repos/clubs.js';

/**
 * The active clubs by slug, kept in memory because every request looks its host up here.
 * Call `refresh()` after a club is added, approved, suspended, renamed or moved to a new address.
 * @param {import('../db/sqlite.js').Db} db
 */
export function createClubDirectory(db) {
  const clubs = clubsRepo(db);
  /** @type {Map<string, import('../tenant/host.js').TenantClub>} */
  let bySlug = new Map();
  /** Old addresses of active clubs → their address now (L25). */
  /** @type {Map<string, string>} */
  let moved = new Map();

  function refresh() {
    moved = new Map(clubs.activeRedirects().map((r) => [r.from, r.to]));
    bySlug = new Map(
      clubs.listActive().map((c) => [
        c.slug,
        {
          id: c.id,
          slug: c.slug,
          name: c.name,
          shortName: c.shortName,
          website: c.website,
          nationalBody: c.nationalBody,
          timeZone: c.timeZone,
        },
      ]),
    );
  }
  refresh();

  return {
    /** @param {string} slug @returns {import('../tenant/host.js').TenantClub | null} */
    find: (slug) => bySlug.get(slug) ?? null,
    /** @param {string} slug An address a club used before. @returns {string | null} Its address now. */
    movedTo: (slug) => moved.get(slug) ?? null,
    refresh,
  };
}

/** @typedef {ReturnType<typeof createClubDirectory>} ClubDirectory */
