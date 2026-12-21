// SPDX-License-Identifier: AGPL-3.0-only
import { HttpError } from '../api/errors.js';

/** Where Cloudflare checks a Turnstile answer. */
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** The header the web app sends the widget's answer in. */
export const HUMAN_CHECK_HEADER = 'x-turnstile-token';

/**
 * @typedef {object} HumanCheck
 * @property {string} siteKey The public key the widget is drawn with (sent to pages by `/site`).
 * @property {(token: string, ip: string) => Promise<boolean>} verify True when Cloudflare says
 *   the answer is good and was made on one of our hosts.
 */

/**
 * Cloudflare Turnstile, the check that a form was sent by a person and not a script. It sits in
 * front of the forms that send email or try passwords (sign-up, log in, password reset, claiming
 * an old account, accepting an invitation as a new account), on top of their rate limits.
 *
 * If Cloudflare can't be reached, or answers with something we can't read, the form goes through
 * and a warning is logged: the rate limits still hold, and an outage at Cloudflare shouldn't stop
 * people logging in on event day. A clear "no" from Cloudflare is always refused.
 *
 * @param {object} options
 * @param {string} options.siteKey
 * @param {string} options.secret From RMLIVE_TURNSTILE_SECRET only.
 * @param {string} options.baseDomain Answers must come from this domain or a host under it.
 * @param {{ warn: (msg: string, meta?: object) => void }} options.log
 * @param {typeof fetch} [options.fetch]
 * @param {number} [options.timeoutMs]
 * @returns {HumanCheck}
 */
export function createTurnstile({
  siteKey,
  secret,
  baseDomain,
  log,
  fetch: doFetch = fetch,
  timeoutMs = 5000,
}) {
  /** @param {string} host */
  const ours = (host) => host === baseDomain || host.endsWith(`.${baseDomain}`);
  return {
    siteKey,
    async verify(token, ip) {
      if (!token || token.length > 2048) return false;
      const form = new URLSearchParams({ secret, response: token });
      if (ip) form.set('remoteip', ip);
      /** @type {any} */
      let answer;
      try {
        const res = await doFetch(SITEVERIFY_URL, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
        answer = await res.json();
      } catch (err) {
        log.warn('Turnstile could not be reached; letting the form through', {
          error: err instanceof Error ? err.name : String(err),
        });
        return true;
      }
      if (typeof answer?.success !== 'boolean') {
        log.warn('Turnstile sent an answer we cannot read; letting the form through');
        return true;
      }
      if (!answer.success) return false;
      // A good answer made on someone else's site with our key (keys are public) doesn't count.
      return typeof answer.hostname === 'string' && ours(answer.hostname.toLowerCase());
    },
  };
}

/**
 * Middleware that refuses a request without a good Turnstile answer in `X-Turnstile-Token`.
 * With no check configured (development, tests, a server without Cloudflare) it does nothing.
 * @param {HumanCheck | null} check
 * @returns {import('express').RequestHandler}
 */
export function requireHuman(check) {
  return async (req, _res, next) => {
    if (!check) return next();
    try {
      const ok = await check.verify(String(req.get(HUMAN_CHECK_HEADER) ?? ''), req.ip ?? '');
      if (ok) return next();
      next(
        new HttpError(
          'forbidden',
          'We could not confirm you are a person. Try the check again, then send the form.',
          { fields: { humanCheck: 'Try the check again.' } },
        ),
      );
    } catch (err) {
      next(err);
    }
  };
}
