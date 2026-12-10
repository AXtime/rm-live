// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from 'node:crypto';
import { newClubKey } from '../../src/clubs/keys.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { clubsRepo } from '../../src/db/repos/clubs.js';
import { apiClient } from './client.js';

// Acting as RM 3 in tests: clubs with keys, and a client that sends what RM sends.

/**
 * Add an active club with a key, straight in the database.
 * @param {import('../../src/db/sqlite.js').Db} db
 * @param {string} slug
 */
export function addClub(db, slug, status = /** @type {'active' | 'suspended'} */ ('active')) {
  const club = clubsRepo(db).insert({
    slug,
    name: `${slug.toUpperCase()} Autocross`,
    shortName: slug.toUpperCase(),
    website: '',
    nationalBody: 'SCCA',
    timeZone: 'America/Los_Angeles',
    status,
    nameKey: slug,
    shortNameKey: slug,
    websiteHost: '',
    createdBy: null,
  });
  return { club, key: setKey(db, club.id) };
}

/**
 * Give the club a new key (replacing the old one) and return it.
 * @param {import('../../src/db/sqlite.js').Db} db
 * @param {number} clubId
 */
export function setKey(db, clubId) {
  const { key, hash, prefix } = newClubKey();
  clubKeysRepo(db).replace({ clubId, kind: 'rm3', keyHash: hash, prefix, createdBy: null });
  return key;
}

export const EVENT = {
  name: 'Season Opener',
  date: '2027-04-11',
  seasonName: '2027',
  eventNumber: 1,
  locationName: 'Packwood',
  conePenaltyMs: 2000,
  maxRunsPerDriver: 4,
  sessions: 1,
  currentSession: 1,
  runGroups: [{ id: 1, name: 'Heat 1', color: '#c00', label: 'H1' }],
};

/** @param {string} first @param {number} bestMs */
export const driver = (first, bestMs) => ({
  firstName: first,
  lastName: 'Driver',
  carNumber: '42',
  className: 'SS',
  paxClass: 'SS',
  paxIndexE4: 8330,
  bestMs,
});

/**
 * A client that speaks for RM with a club key.
 * @param {string} url
 * @param {string} key
 */
export function rm(url, key, epoch = randomUUID()) {
  const api = apiClient(url);
  const auth = { authorization: `Bearer ${key}` };
  return {
    epoch,
    hello: () => api.get('/hello', auth),
    /** @param {unknown[]} events @param {Record<string, unknown>} [extra] */
    send: (events, extra = {}) =>
      api.post('/ingest', { protocol: 1, rmVersion: '3.0.0', epoch, events, ...extra }, auth),
    /** A whole event, every change carrying `id`. */
    full(
      /** @type {string} */ liveId,
      /** @type {number} */ id,
      rows = /** @type {any[]} */ ([]),
      event = /** @type {Record<string, unknown>} */ (EVENT),
    ) {
      return this.send([
        {
          liveId,
          full: true,
          changes: [
            { id, kind: 'event', rowId: 0, deleted: false, data: event },
            ...rows.map((r) => ({ id, deleted: false, ...r })),
          ],
        },
      ]);
    },
    /** @param {string} liveId @param {any[]} changes */
    delta(liveId, changes) {
      return this.send([{ liveId, full: false, changes }]);
    },
  };
}
