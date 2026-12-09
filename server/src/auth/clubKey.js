// SPDX-License-Identifier: AGPL-3.0-only
import { HttpError } from '../api/errors.js';
import { hashClubKey } from '../clubs/keys.js';
import { clubKeysRepo } from '../db/repos/clubKeys.js';
import { clubsRepo } from '../db/repos/clubs.js';

/**
 * The club whose key this request carries (`Authorization: Bearer <club key>`). The key alone
 * decides the club: a club key authorizes exactly one club. 401 for a missing, unknown or rotated
 * key; 403 when the club isn't active (waiting for approval, or suspended).
 * @param {import('../db/sqlite.js').Db} db
 * @param {import('express').Request} req
 * @returns {{ club: import('../db/repos/clubs.js').Club, keyId: number }}
 */
export function clubFromKey(db, req) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? '');
  if (!match) throw new HttpError('unauthorized', 'Send the club key as a Bearer token');
  const key = clubKeysRepo(db).findLive(hashClubKey(match[1]));
  // Only RM 3 keys: an RM 2.3 key travels over plain HTTP and works only on RM 2.3's calls.
  if (key?.kind !== 'rm3')
    throw new HttpError('unauthorized', 'This club key is not valid or was replaced');
  const club = clubsRepo(db).getById(key.clubId);
  if (!club) throw new HttpError('unauthorized', 'This club key is not valid or was replaced');
  if (club.status !== 'active') {
    throw new HttpError('forbidden', 'This club is not active on RM Live');
  }
  return { club, keyId: key.id };
}
