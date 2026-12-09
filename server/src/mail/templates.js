// SPDX-License-Identifier: GPL-3.0-only

// The emails RM Live sends, as plain text. Each returns { subject, text }; the caller adds `to`.

const SIGN_OFF =
  "\n\n— RM Live, live.axti.me\nYou got this email because someone used this address on RM Live. If that wasn't you, you can ignore it.";

/**
 * @param {{ name: string, link: string }} p
 * @returns {{ subject: string, text: string }}
 */
export function verifyEmail({ name, link }) {
  return {
    subject: 'Confirm your email for RM Live',
    text: `Hi ${name},\n\nConfirm your email address to finish setting up your RM Live account:\n\n${link}\n\nThe link works once and expires in 3 days.${SIGN_OFF}`,
  };
}

/**
 * Sent instead of a new account when someone signs up with an address that already has one, so
 * sign-up never reveals which addresses are registered.
 * @param {{ name: string, loginLink: string, resetLink: string }} p
 * @returns {{ subject: string, text: string }}
 */
export function alreadyRegistered({ name, loginLink, resetLink }) {
  return {
    subject: 'You already have an RM Live account',
    text: `Hi ${name},\n\nSomeone tried to sign up for RM Live with this address, but it already has an account.\n\nLog in: ${loginLink}\nForgot your password? ${resetLink}${SIGN_OFF}`,
  };
}

/**
 * Sent when someone signs up again with an address whose account was never confirmed. Choosing
 * the password through this link finishes the account, so whoever started it can't keep it.
 * It doesn't greet by name: the name was typed by whoever started the account.
 * @param {{ link: string }} p
 * @returns {{ subject: string, text: string }}
 */
export function finishSignup({ link }) {
  return {
    subject: 'Finish setting up your RM Live account',
    text: `Hi,\n\nAn RM Live account was started with this address but never confirmed. To finish it, choose your password here:\n\n${link}\n\nThe link works once and expires in 1 hour.${SIGN_OFF}`,
  };
}

/**
 * @param {{ name: string, link: string }} p
 * @returns {{ subject: string, text: string }}
 */
export function resetPassword({ name, link }) {
  return {
    subject: 'Reset your RM Live password',
    text: `Hi ${name},\n\nUse this link to choose a new password:\n\n${link}\n\nThe link works once and expires in 1 hour. Your password stays the same until you use it.${SIGN_OFF}`,
  };
}

/**
 * @param {{ name: string }} p
 * @returns {{ subject: string, text: string }}
 */
export function passwordChanged({ name }) {
  return {
    subject: 'Your RM Live password was changed',
    text: `Hi ${name},\n\nThe password for your RM Live account was just changed, and every other device was logged out.\n\nIf you didn't do this, reset your password straight away from the login page.${SIGN_OFF}`,
  };
}
