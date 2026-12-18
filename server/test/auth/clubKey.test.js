// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveClubKeyId } from '../../src/auth/clubKey.js';
import { newLegacyKey } from '../../src/clubs/keys.js';
import { clubKeysRepo } from '../../src/db/repos/clubKeys.js';
import { testDb } from '../helpers/db.js';
import { addClub, setKey } from '../helpers/rm.js';

/** @param {{ authorization?: string, cloudkey?: string }} parts */
const req = ({ authorization, cloudkey }) =>
  /** @type {import('express').Request} */ (
    /** @type {unknown} */ ({
      headers: authorization ? { authorization } : {},
      query: cloudkey ? { cloudkey } : {},
    })
  );

test('liveClubKeyId: the id of a live RM 3 or RM 2.3 key; null for none, unknown or replaced', (t) => {
  const db = testDb(t);
  const a = addClub(db, 'nwr');
  const b = addClub(db, 'sfr');
  const legacy = newLegacyKey();
  clubKeysRepo(db).replace({
    clubId: b.club.id,
    kind: 'rm2-legacy',
    keyHash: legacy.hash,
    prefix: legacy.prefix,
    createdBy: null,
  });

  const keys = clubKeysRepo(db);
  assert.equal(
    liveClubKeyId(db, req({ authorization: `Bearer ${a.key}` })),
    keys.current(a.club.id, 'rm3')?.id,
  );
  assert.equal(
    liveClubKeyId(db, req({ cloudkey: legacy.key })),
    keys.current(b.club.id, 'rm2-legacy')?.id,
  );
  assert.equal(liveClubKeyId(db, req({})), null);
  assert.equal(liveClubKeyId(db, req({ authorization: `Bearer rml_${'x'.repeat(43)}` })), null);
  assert.equal(liveClubKeyId(db, req({ cloudkey: 'not-a-key' })), null);
  setKey(db, a.club.id);
  assert.equal(liveClubKeyId(db, req({ authorization: `Bearer ${a.key}` })), null, 'replaced');
});
