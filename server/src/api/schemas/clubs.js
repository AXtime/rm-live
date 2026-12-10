// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';
import { isSlugShape } from '../../tenant/host.js';
import { EmailSchema, NameSchema, PasswordSchema, TokenSchema } from './auth.js';

const TIME_ZONES = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

/**
 * Optional free text: trimmed, empty becomes null.
 * @param {number} max
 * @param {string} message
 */
const optionalText = (max, message) =>
  v.optional(
    v.pipe(
      v.nullable(v.string(message)),
      v.transform((s) => (s == null ? null : s.trim() || null)),
      v.check((s) => s == null || s.length <= max, `Use at most ${max} characters`),
    ),
    null,
  );

export const SlugSchema = v.pipe(
  v.string('Choose a web address'),
  v.trim(),
  v.toLowerCase(),
  v.check(
    isSlugShape,
    'Use 3 to 30 letters, digits and single hyphens, not starting or ending with a hyphen',
  ),
);

/** An IANA time zone this server knows. */
export const TimeZoneSchema = v.pipe(
  v.string('Choose a time zone'),
  v.check((s) => TIME_ZONES.has(s), 'Choose a time zone from the list'),
);

export const RegisterClubSchema = v.object({
  name: v.pipe(
    v.string('Enter the club’s name'),
    v.trim(),
    v.minLength(3, 'Enter the club’s full name'),
    v.maxLength(100, 'Use at most 100 characters'),
  ),
  shortName: v.pipe(
    v.string('Enter a short name'),
    v.trim(),
    v.minLength(2, 'Use at least 2 characters'),
    v.maxLength(20, 'Use at most 20 characters'),
  ),
  slug: SlugSchema,
  website: v.optional(
    v.pipe(
      v.nullable(v.string('Enter a web address')),
      v.transform((s) => (s == null ? null : s.trim() || null)),
      v.check((s) => s == null || s.length <= 200, 'Use at most 200 characters'),
      v.check(
        (s) => s == null || /^(https?:\/\/)?[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(s),
        'Enter a web address, like https://example.org',
      ),
    ),
    null,
  ),
  nationalBody: optionalText(60, 'Enter the sanctioning body'),
  timeZone: TimeZoneSchema,
  /** Set after the person was told the club looks like an existing one, and confirmed. */
  confirmDifferent: v.optional(v.boolean(), false),
});

export const SlugCheckQuerySchema = v.object({
  slug: v.optional(v.string(), ''),
  name: v.optional(v.pipe(v.string(), v.maxLength(100)), ''),
  shortName: v.optional(v.pipe(v.string(), v.maxLength(20)), ''),
});

export const InviteSchema = v.object({
  email: EmailSchema,
  role: v.picklist(['admin', 'manager'], 'Choose Admin or Manager'),
});

export const RoleSchema = v.object({
  role: v.picklist(['admin', 'manager'], 'Choose Admin or Manager'),
});

export const InvitationTokenSchema = v.object({ token: TokenSchema });

export const AcceptAsNewSchema = v.object({
  token: TokenSchema,
  name: NameSchema,
  password: PasswordSchema,
});

export const HandoffSchema = v.object({ slug: SlugSchema });

export const DecisionSchema = v.object({
  decision: v.picklist(['approved', 'rejected'], 'Choose approve or reject'),
});

/** Positive integer path parameters. */
export const IdParamSchema = v.pipe(
  v.string(),
  v.regex(/^[1-9][0-9]{0,15}$/, 'Not a valid id'),
  v.transform(Number),
);
