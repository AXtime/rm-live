// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from 'node:crypto';

/** Every RM 3 club key starts with this, so a leaked key is easy to recognise and search for. */
export const KEY_PREFIX = 'rml_';

/** How much of the key is kept to tell keys apart: `rml_` and 8 more characters. */
const SHOWN_LENGTH = KEY_PREFIX.length + 8;

/**
 * A new random club key (256 bits), the hash to store and the start of it to show.
 * @returns {{ key: string, hash: string, prefix: string }}
 */
export function newClubKey() {
  const key = KEY_PREFIX + randomBytes(32).toString('base64url');
  return { key, hash: hashClubKey(key), prefix: key.slice(0, SHOWN_LENGTH) };
}

/**
 * The SHA-256 a key is stored and looked up by. Keys are long and random, so a plain hash is
 * enough; a slow hash would only slow down every upload from RM.
 * @param {string} key
 */
export function hashClubKey(key) {
  return createHash('sha256').update(key).digest('hex');
}

/** Every RM 2.3 key made here starts with this. */
export const LEGACY_KEY_PREFIX = 'rm2_';

/**
 * A new random RM 2.3 cloud key. RM 2.3 only takes keys of exactly 32 characters, so it is
 * `rm2_` and 28 more (168 bits). It is sent in the query string over plain HTTP by RM 2.3, so it
 * is kept apart from the RM 3 key: leaking one doesn't leak the other.
 * @returns {{ key: string, hash: string, prefix: string }}
 */
export function newLegacyKey() {
  const key = LEGACY_KEY_PREFIX + randomBytes(21).toString('base64url');
  return { key, hash: hashClubKey(key), prefix: key.slice(0, SHOWN_LENGTH) };
}
