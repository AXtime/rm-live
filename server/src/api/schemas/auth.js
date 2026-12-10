// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';

export const PASSWORD_MIN_LENGTH = 10;

export const PasswordSchema = v.pipe(
  v.string('Enter a password'),
  v.minLength(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`),
  v.maxLength(200, 'Use at most 200 characters'),
);

export const EmailSchema = v.pipe(
  v.string('Enter your email address'),
  v.trim(),
  v.toLowerCase(),
  v.minLength(1, 'Enter your email address'),
  v.maxLength(254, 'Use at most 254 characters'),
  v.email('Enter a valid email address'),
);

export const NameSchema = v.pipe(
  v.string('Enter your name'),
  v.trim(),
  v.minLength(1, 'Enter your name'),
  v.maxLength(100, 'Use at most 100 characters'),
);

/** Tokens from email links: 32 random bytes in base64url. */
export const TokenSchema = v.pipe(
  v.string('The link is incomplete'),
  v.regex(/^[A-Za-z0-9_-]{43}$/, 'The link is incomplete'),
);

/**
 * Where to go after the email link: a path on the platform (such as `/link/KQ7M-3XPA` while
 * connecting RM), never another site.
 */
export const NextPathSchema = v.pipe(
  v.string(),
  v.maxLength(200, 'Use at most 200 characters'),
  v.regex(/^\/(?![/\\])[A-Za-z0-9\-._~!$&'()*+,;=:@/?%]*$/, 'Not a path on this site'),
);

export const SignupSchema = v.object({
  name: NameSchema,
  email: EmailSchema,
  password: PasswordSchema,
  next: v.optional(NextPathSchema),
});

export const LoginSchema = v.object({
  email: EmailSchema,
  password: v.pipe(v.string('Enter your password'), v.minLength(1, 'Enter your password')),
});

export const TokenBodySchema = v.object({ token: TokenSchema });

export const ResetRequestSchema = v.object({ email: EmailSchema });

export const ResetConfirmSchema = v.object({ token: TokenSchema, password: PasswordSchema });

export const ChangePasswordSchema = v.object({
  currentPassword: v.pipe(
    v.string('Enter your current password'),
    v.minLength(1, 'Enter your current password'),
  ),
  newPassword: PasswordSchema,
});

export const UpdateMeSchema = v.object({ name: NameSchema });

export const VerifySchema = v.object({
  token: TokenSchema,
  password: v.pipe(v.string('Enter your password'), v.minLength(1, 'Enter your password')),
});
