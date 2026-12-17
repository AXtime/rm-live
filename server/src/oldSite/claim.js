// SPDX-License-Identifier: AGPL-3.0-only
import { giveOldBackups } from '../backups/oldBackups.js';
import { auditRepo } from '../db/repos/audit.js';
import { membershipsRepo } from '../db/repos/memberships.js';
import { oldBackupsRepo } from '../db/repos/oldBackups.js';
import { oldSiteRepo } from '../db/repos/oldSite.js';
import { rejoinsRepo } from '../db/repos/rejoins.js';

/**
 * A club brought from the old site (L11) goes live: the person becomes its Admin, and its RM 2.3
 * backups from the old site (L7) come with it. Its old results stay hidden until an Admin shows
 * them. Its other Admins from the old site wait to rejoin: whoever brings the club back decides
 * who else runs it. Call inside a transaction, for a club that is still unclaimed.
 * @param {import('../db/sqlite.js').Db} db
 * @param {{ clubId: number, userId: number, timeZone: string, by: 'key' | 'account' | 'pairing', ip?: string | null }} c
 * @returns {number} How many old backups came with it.
 */
export function claimOldClub(db, { clubId, userId, timeZone, by, ip = null }) {
  const old = oldSiteRepo(db);
  old.claim(clubId, timeZone);
  membershipsRepo(db).upsert(clubId, userId, 'admin');
  const waiting = rejoinsRepo(db).holdOthers(clubId, userId);
  let backups = 0;
  for (const legacyId of old.legacyIdsOf(clubId)) {
    backups += giveOldBackups(db, oldBackupsRepo(db).unclaimedByOldClub(legacyId), clubId);
  }
  auditRepo(db).add({
    clubId,
    userId,
    action: 'club.claimed',
    detail: { by, backups, waiting },
    ip,
  });
  return backups;
}
