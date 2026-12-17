// SPDX-License-Identifier: AGPL-3.0-only
import { HttpError } from '../api/errors.js';
import { clubsRepo } from '../db/repos/clubs.js';
import { RESERVED_SLUGS } from '../tenant/reserved.js';
import { recordClubChange } from './changes.js';

/**
 * Move a club to a new web address (L25), for its Admins or a site admin. The old address keeps
 * redirecting to the new one and stays the club's, so no other club can take it and old shared
 * links still work. RM is unaffected: it sends to live.axti.me with the club's key. Every Admin
 * is emailed.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {import('../mail/mailer.js').Mailer} deps.mailer
 * @param {import('../api/clubs.js').Urls} deps.urls
 * @param {import('../log.js').Logger} deps.log
 * @param {import('./directory.js').ClubDirectory | null} deps.directory
 * @param {object} change
 * @param {number} change.clubId
 * @param {string} change.slug The new address, already shaped by SlugSchema.
 * @param {import('../db/repos/users.js').User} change.actor
 * @param {string | null} change.ip
 * @returns {Promise<import('../db/repos/clubs.js').Club>} The club at its new address.
 */
export async function changeClubAddress({ db, mailer, urls, log, directory }, change) {
  const clubs = clubsRepo(db);
  const { before, after } = db.transaction(() => {
    const before = clubs.getById(change.clubId);
    if (!before) throw new HttpError('not_found', 'No such club');
    // An unclaimed club from the old site gets its address from whoever claims it (L11).
    if (before.unclaimed) {
      throw new HttpError('conflict', 'Whoever claims this club chooses its address');
    }
    if (before.slug === change.slug) {
      throw new HttpError('validation', 'That is already the club’s address', {
        fields: { slug: 'That is already the club’s address' },
      });
    }
    const problem = RESERVED_SLUGS.has(change.slug)
      ? 'That address is reserved'
      : clubs.slugTaken(change.slug) && !clubs.hadSlug(before.id, change.slug)
        ? 'Another club uses that address'
        : null;
    if (problem) throw new HttpError('conflict', problem, { fields: { slug: problem } });
    clubs.changeSlug(before.id, change.slug);
    return {
      before,
      after: /** @type {import('../db/repos/clubs.js').Club} */ (clubs.getById(before.id)),
    };
  });
  directory?.refresh();
  await recordClubChange(
    { db, mailer, urls, log },
    {
      club: { id: after.id, slug: after.slug, name: after.name },
      actor: change.actor,
      action: 'club.address_changed',
      detail: { from: before.slug, to: after.slug },
      summary: `The club's web address changed from ${urls.clubHost(before.slug)} to ${urls.clubHost(after.slug)}. The old address sends people to the new one.`,
      ip: change.ip,
    },
  );
  return after;
}
