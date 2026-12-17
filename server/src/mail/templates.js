// SPDX-License-Identifier: AGPL-3.0-only

// The emails RM Live sends, as plain text. Each returns { subject, text }; the caller adds `to`.

const SIGN_OFF =
  "\n\n— RM Live, live.axti.me\nYou got this email because someone used this address on RM Live. If that wasn't you, you can ignore it.";

/**
 * @param {{ name: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function verifyEmail({ name, link }) {
  return {
    kind: 'verifyEmail',
    subject: 'Confirm your email for RM Live',
    text: `Hi ${name},\n\nConfirm your email address to finish setting up your RM Live account:\n\n${link}\n\nThe link works once and expires in 3 days.${SIGN_OFF}`,
  };
}

/**
 * Sent instead of a new account when someone signs up with an address that already has one, so
 * sign-up never reveals which addresses are registered.
 * @param {{ name: string, loginLink: string, resetLink: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function alreadyRegistered({ name, loginLink, resetLink }) {
  return {
    kind: 'alreadyRegistered',
    subject: 'You already have an RM Live account',
    text: `Hi ${name},\n\nSomeone tried to sign up for RM Live with this address, but it already has an account.\n\nLog in: ${loginLink}\nForgot your password? ${resetLink}${SIGN_OFF}`,
  };
}

/**
 * Sent when someone signs up again with an address whose account was never confirmed. Choosing
 * the password through this link finishes the account, so whoever started it can't keep it.
 * It doesn't greet by name: the name was typed by whoever started the account.
 * @param {{ link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function finishSignup({ link }) {
  return {
    kind: 'finishSignup',
    subject: 'Finish setting up your RM Live account',
    text: `Hi,\n\nAn RM Live account was started with this address but never confirmed. To finish it, choose your password here:\n\n${link}\n\nThe link works once and expires in 1 hour.${SIGN_OFF}`,
  };
}

/**
 * @param {{ name: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function resetPassword({ name, link }) {
  return {
    kind: 'resetPassword',
    subject: 'Reset your RM Live password',
    text: `Hi ${name},\n\nUse this link to choose a new password:\n\n${link}\n\nThe link works once and expires in 1 hour. Your password stays the same until you use it.${SIGN_OFF}`,
  };
}

/**
 * Taking back an account from the old live.axti.me (L11). It is a password-reset link: following
 * it proves the address, and the old site's password is never used.
 * @param {{ name: string, clubs: string[], link: string, back?: string[] }} p `back`: clubs
 *   they ran that someone else already brought back.
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function claimAccount({ name, clubs, link, back = [] }) {
  const waiting = clubs.length
    ? `\n\nWaiting for you: ${clubs.join(', ')}, with ${clubs.length === 1 ? 'its' : 'their'} events, results and backups from the old site. Nothing is public until you choose.`
    : '';
  const already = back.length
    ? `\n\nAlready back: ${back.join(', ')}. Someone else brought ${back.length === 1 ? 'it' : 'them'} back; after choosing your password you can ask to rejoin.`
    : '';
  return {
    kind: 'claimAccount',
    subject: 'Claim your account from the old live.axti.me',
    text: `Hi ${name},\n\nYour account from the old live.axti.me is on the new RM Live. To take it back, choose a password here:\n\n${link}${waiting}${already}\n\nAfter that, RM Live walks you through bringing your club back. The link works once and expires in 1 hour. Your old password isn't used.${SIGN_OFF}`,
  };
}

/**
 * To a club's Admins: one of its Admins from the old site took their account back and asks to
 * rejoin the club (L11).
 * @param {{ clubName: string, name: string, email: string, role: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function rejoinAsked({ clubName, name, email, role, link }) {
  return {
    kind: 'rejoinAsked',
    subject: `${clubName}: ${name} asks to rejoin`,
    text: `Hi,\n\n${name} <${email}> was ${/^[AEIOU]/.test(role) ? 'an' : 'a'} ${role} of ${clubName} on the old live.axti.me. They took their account back and ask to rejoin the club on RM Live.\n\nIf you know them, let them in as Admin or Manager on the club's admin page. If not, decline:\n\n${link}\n\nNothing changes until one of the club's Admins answers.${SIGN_OFF}`,
  };
}

/**
 * To someone who asked to rejoin a club: its Admins' answer (L11).
 * @param {{ name: string, clubName: string, role: string | null, link: string }} p `role` null
 *   when they declined.
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function rejoinAnswered({ name, clubName, role, link }) {
  if (!role) {
    return {
      kind: 'rejoinAnswered',
      subject: `${clubName} on RM Live`,
      text: `Hi ${name},\n\nThe Admins of ${clubName} didn't let you rejoin the club on RM Live. If you think that's a mistake, ask one of them to invite you.${SIGN_OFF}`,
    };
  }
  return {
    kind: 'rejoinAnswered',
    subject: `You're back in ${clubName}`,
    text: `Hi ${name},\n\nThe Admins of ${clubName} let you rejoin the club on RM Live as ${/^[AEIOU]/.test(role) ? 'an' : 'a'} ${role}.\n\nThe club's admin page: ${link}${SIGN_OFF}`,
  };
}

/**
 * @param {{ name: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function passwordChanged({ name }) {
  return {
    kind: 'passwordChanged',
    subject: 'Your RM Live password was changed',
    text: `Hi ${name},\n\nThe password for your RM Live account was just changed, and every other device was logged out.\n\nIf you didn't do this, reset your password straight away from the login page.${SIGN_OFF}`,
  };
}

/**
 * To an account's old address when a site admin changes it (L24).
 * @param {{ name: string, newEmail: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function emailChanged({ name, newEmail }) {
  return {
    kind: 'emailChanged',
    subject: 'A new email address for your RM Live account',
    text: `Hi ${name},\n\nAn RM Live site admin sent a link to ${newEmail} to move your account to that address. It moves only when someone follows that link and enters your account's password. Until then nothing changes.\n\nIf you didn't ask for this, tell your club's Admins or RM Live's site admins straight away.${SIGN_OFF}`,
  };
}

const ROLE_NAMES = { admin: 'Admin', manager: 'Manager', member: 'Member' };

/** @param {string} role */
export function roleName(role) {
  return ROLE_NAMES[/** @type {keyof typeof ROLE_NAMES} */ (role)] ?? role;
}

/**
 * @param {{ clubName: string, role: string, invitedBy: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function invitation({ clubName, role, invitedBy, link }) {
  return {
    kind: 'invitation',
    subject: `${invitedBy} invited you to ${clubName} on RM Live`,
    text: `Hi,\n\n${invitedBy} invited you to help run ${clubName} on RM Live as ${article(roleName(role))} ${roleName(role)}.\n\nAccept the invitation:\n\n${link}\n\nThe link works once and expires in 7 days. You'll log in or create an account with this email address.${SIGN_OFF}`,
  };
}

/** @param {string} word */
function article(word) {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

/**
 * Sent to every Admin of a club when its people or key change (NR-03), so a takeover can't
 * happen quietly.
 * @param {{ clubName: string, change: string, by: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function clubChanged({ clubName, change, by, link }) {
  return {
    kind: 'clubChanged',
    subject: `${clubName}: ${change}`,
    text: `Hi,\n\nA change was made to ${clubName} on RM Live:\n\n  ${change}\n  By: ${by}\n\nSee the club's people and history: ${link}\n\nIf you don't recognise this change, check the club's people and key right away.${SIGN_OFF}`,
  };
}

/**
 * @param {{ name: string, clubName: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function clubApproved({ name, clubName, link }) {
  return {
    kind: 'clubApproved',
    subject: `${clubName} is live on RM Live`,
    text: `Hi ${name},\n\n${clubName} was approved and is now live at:\n\n${link}\n\nLog in there to create the club key for RM and invite the people who help run the club.${SIGN_OFF}`,
  };
}

/**
 * @param {{ name: string, clubName: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function clubRejected({ name, clubName }) {
  return {
    kind: 'clubRejected',
    subject: `${clubName} was not added to RM Live`,
    text: `Hi ${name},\n\n${clubName} looked like a club that is already on RM Live, so it wasn't added. If you help run that club, ask one of its Admins to invite you. If it's a different club, reply to this email and say how it differs.${SIGN_OFF}`,
  };
}

/**
 * To site admins: a club is waiting for approval.
 * @param {{ clubName: string, reason: string, matched: string | null, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function approvalNeeded({ clubName, reason, matched, link }) {
  return {
    kind: 'approvalNeeded',
    subject: `Club waiting for approval: ${clubName}`,
    text: `${clubName} was registered and is waiting for approval.\n\nReason: ${reason}${matched ? `\nLooks like: ${matched}` : ''}\n\nReview it: ${link}${SIGN_OFF}`,
  };
}

/**
 * The site admin's news to club Admins (L9, Q-12), with the person's own link to stop them.
 * @param {{ name: string, subject: string, text: string, unsubscribe: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function announcement({ name, subject, text, unsubscribe }) {
  return {
    kind: 'announcement',
    subject,
    text: `Hi ${name},\n\n${text}\n\n— RM Live, live.axti.me\nYou got this because you're an Admin of a club on RM Live. To stop these emails: ${unsubscribe}`,
  };
}

/**
 * To a club's Admins: the site admin suspended or reactivated the club, or merged it.
 * @param {{ clubName: string, what: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function clubStatusChanged({ clubName, what }) {
  return {
    kind: 'clubStatusChanged',
    subject: `${clubName}: ${what}`,
    text: `Hi,\n\n${what}.\n\nIf you have questions, reply to this email.${SIGN_OFF}`,
  };
}

/** What a viewer chose when reporting a photo (L20). */
export const PHOTO_REPORT_REASONS = {
  me: "I'm in it and want it taken down",
  inappropriate: "It shouldn't be shown",
  other: 'Something else',
};

/**
 * Sent to a club's Admins when a viewer reports one of its photos (L20), once while the photo
 * has reports waiting.
 * @param {{ clubName: string, eventName: string, reason: keyof typeof PHOTO_REPORT_REASONS, note: string, link: string }} p
 * @returns {{ kind: string, subject: string, text: string }}
 */
export function photoReported({ clubName, eventName, reason, note, link }) {
  const said = note ? `\n  They wrote: "${note}"` : '';
  return {
    kind: 'photoReported',
    subject: `${clubName}: a photo was reported`,
    text: `Hi,\n\nSomeone reported a photo of ${eventName} on RM Live:\n\n  ${PHOTO_REPORT_REASONS[reason]}${said}\n\nThe photo still shows until an Admin or Manager hides it. Look at it on the club admin page: ${link}${SIGN_OFF}`,
  };
}
