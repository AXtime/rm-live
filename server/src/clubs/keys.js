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
