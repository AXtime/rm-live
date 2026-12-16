// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';
import { RESET_TTL_MS } from '../api/auth.js';
import { EmailSchema, NameSchema } from '../api/schemas/auth.js';
import { newToken, tokenToId } from '../auth/sessions.js';
import { auditRepo } from '../db/repos/audit.js';
import { emailTokensRepo } from '../db/repos/emailTokens.js';
import { NO_PASSWORD_YET, usersRepo } from '../db/repos/users.js';

/**
 * The address of a page on the platform host, as emailed links spell it.
 * @param {Pick<import('../config.js').Config, 'publicScheme' | 'baseDomain' | 'publicPort'>} config
 * @param {string} path
 */
export function platformUrlFor(config, path) {
  const port = config.publicPort ? `:${config.publicPort}` : '';
  return `${config.publicScheme}://live.${config.baseDomain}${port}${path}`;
}

/**
 * `npm run db -- site-admin <email> [--name <name>] [--remove]` and `npm run db -- site-admins`
 * (L17). Whoever can run commands on the server is already trusted, so this is how the first
 * site admin is made, and how a mistake is undone when no site admin can log in.
 *
 * An address with no account yet, or an account whose email isn't confirmed, gets a one-time
 * set-password link printed here only: never logged, emailed or kept in the history. Following
 * it sets the password and proves the address, as a password reset does, so the first site admin
 * doesn't need mail working. An account from the old site that hasn't been taken back is refused:
 * a site admin always has a password chosen on this site.
 *
 * @param {object} deps
 * @param {import('../db/sqlite.js').Db} deps.db
 * @param {Pick<import('../config.js').Config, 'publicScheme' | 'baseDomain' | 'publicPort'>} deps.config
 * @param {string[]} deps.args What follows `site-admin` (or nothing, for `site-admins`).
 * @param {boolean} deps.list True for `site-admins`.
 * @param {(s: string) => void} deps.out
 * @returns {number} Exit code.
 */
export function siteAdminCommand({ db, config, args, list, out }) {
  const users = usersRepo(db);
  if (list) {
    const admins = users.listSiteAdmins();
    if (!admins.length) {
      out('No site admins. Make one: npm run db -- site-admin <email>');
      return 0;
    }
    for (const u of admins) {
      const state = [
        u.emailVerifiedAt == null ? 'email not confirmed' : '',
        u.disabled ? 'disabled' : '',
      ].filter(Boolean);
      out(`${u.email}  ${u.name}${state.length ? `  (${state.join(', ')})` : ''}`);
    }
    return 0;
  }

  const parsed = parseArgs(args);
  if (typeof parsed === 'string') {
    out(parsed);
    return 2;
  }
  const { email, name, remove } = parsed;
  const audit = auditRepo(db);
  const existing = users.getByEmail(email);

  if (remove) {
    if (!existing?.isSiteAdmin) {
      out(`${email} is not a site admin`);
      return 1;
    }
    db.transaction(() => {
      users.setSiteAdmin(existing.id, false);
      audit.add({
        clubId: null,
        userId: null,
        action: 'user.not_site_admin',
        detail: { name: existing.name, email: existing.email, by: 'command line' },
      });
    });
    out(`${existing.email} is no longer a site admin`);
    if (!users.siteAdminEmails().length) out(NOBODY_LEFT);
    return 0;
  }

  if (existing?.disabled) {
    out(`The account for ${existing.email} is disabled; enable it on the site admin page first`);
    return 1;
  }
  if (existing && users.isOldSiteNotTakenBack(existing.id)) {
    out(
      `${existing.email} came from the old site and hasn't been taken back. Use Forgot password on the login page first, then run this again.`,
    );
    return 1;
  }

  const link = db.transaction(() => {
    const user =
      existing ??
      users.insert({
        email,
        name: name ?? email.split('@')[0],
        passwordHash: NO_PASSWORD_YET,
      });
    if (!user.isSiteAdmin) {
      users.setSiteAdmin(user.id, true);
      audit.add({
        clubId: null,
        userId: null,
        action: 'user.site_admin',
        detail: {
          name: user.name,
          email: user.email,
          by: 'command line',
          ...(existing ? {} : { created: true }),
        },
      });
    }
    if (user.emailVerifiedAt != null) return null;
    const token = newToken();
    emailTokensRepo(db).replace({
      id: tokenToId(token),
      userId: user.id,
      purpose: 'reset',
      email: user.email,
      expiresAt: db.clock() + RESET_TTL_MS,
    });
    return platformUrlFor(config, `/reset-password?token=${token}`);
  });

  if (!link) {
    out(`${email} is a site admin`);
    return 0;
  }
  out(`${email} is a site admin once its password is set. Open this link within an hour, once:`);
  out('');
  out(`  ${link}`);
  out('');
  out('It works like a password reset link: anyone with it can set the password, so keep it to');
  out('yourself. Run this command again for a new one.');
  return 0;
}

const NOBODY_LEFT =
  'There is no verified, enabled site admin now: nobody gets approval or nightly emails.';

/**
 * @param {string[]} args
 * @returns {{ email: string, name: string | undefined, remove: boolean } | string} The
 *   arguments, or what's wrong with them.
 */
function parseArgs(args) {
  /** @type {string | undefined} */
  let email;
  /** @type {string | undefined} */
  let name;
  let remove = false;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--remove') remove = true;
    else if (a === '--name') {
      name = args[i + 1];
      i += 1;
      if (name === undefined) return 'Give a name after --name';
    } else if (a.startsWith('--')) return `Unknown option ${a}`;
    else if (email === undefined) email = a;
    else return `Unexpected ${a}`;
  }
  if (email === undefined) return 'Give the account’s email address';
  const e = v.safeParse(EmailSchema, email);
  if (!e.success) return `${email} is not an email address`;
  if (name !== undefined) {
    const n = v.safeParse(NameSchema, name);
    if (!n.success) return `Name: ${n.issues[0].message}`;
    name = n.output;
  }
  return { email: e.output, name, remove };
}
