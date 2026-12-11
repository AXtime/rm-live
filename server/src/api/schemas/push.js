// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';

// Web push for followed drivers (A1).

/**
 * Base64url text that decodes to exactly `bytes` bytes.
 * @param {number} bytes
 * @param {(raw: Buffer) => boolean} [check] More to check on the bytes.
 */
const b64url = (bytes, check = () => true) =>
  v.pipe(
    v.string('must be text'),
    v.maxLength(200, 'is too long'),
    v.regex(/^[A-Za-z0-9_-]+={0,2}$/, 'must be base64url'),
    v.check((text) => {
      const raw = Buffer.from(text.replace(/=+$/, ''), 'base64url');
      return raw.length === bytes && check(raw);
    }, `must be ${bytes} bytes`),
  );

/** What `PushSubscription.toJSON()` gives, which the page sends as it is. */
export const DeviceSchema = v.object({
  subscription: v.object({
    endpoint: v.pipe(
      v.string('must be text'),
      v.maxLength(1000, 'is too long'),
      v.url('must be a URL'),
    ),
    // A P-256 public key (65 bytes) and a 16-byte secret, in base64url.
    keys: v.object({ p256dh: b64url(65, (raw) => raw[0] === 4), auth: b64url(16) }),
  }),
});

/** A car number as RM shows it. */
export const CarSchema = v.pipe(
  v.string(),
  v.trim(),
  v.toUpperCase(),
  v.minLength(1, 'must not be empty'),
  v.maxLength(20, 'at most 20 characters'),
  v.regex(/^[\p{L}\p{N} _.-]+$/u, 'must be letters, digits, spaces, dots or dashes'),
);
