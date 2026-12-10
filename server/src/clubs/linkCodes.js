// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes, randomInt } from 'node:crypto';

// Pairing and connect codes (L12): 8 characters of Crockford's base32 (no I, L, O or U), 40
// bits, shown as two groups of four (KQ7M-3XPA). Typed codes forgive case, spaces, dashes and
// the look-alikes I, L (for 1) and O (for 0). Only a hash is stored.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A new code, as shown: `XXXX-XXXX`. */
export function newLinkCode() {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * The code as typed, in its stored form, or null when it can't be one of ours.
 * @param {string} typed
 */
export function normalizeLinkCode(typed) {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return code.length === 8 && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** @param {string} normalized @param {'pair' | 'connect'} kind */
export function hashLinkCode(normalized, kind) {
  return createHash('sha256').update(`${kind}:${normalized}`).digest('hex');
}

/** The secret RM's server polls with (256 bits), and its hash. */
export function newPollSecret() {
  const secret = randomBytes(32).toString('base64url');
  return { secret, hash: hashPollSecret(secret) };
}

/** @param {string} secret */
export function hashPollSecret(secret) {
  return createHash('sha256').update(`poll:${secret}`).digest('hex');
}
