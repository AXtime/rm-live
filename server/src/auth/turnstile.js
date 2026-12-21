// SPDX-License-Identifier: AGPL-3.0-only
import { HttpError } from '../api/errors.js';
import { createRateLimiter } from './rateLimit.js';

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
 * If Cloudflare is down (no answer, a 5xx, an answer we can't read, or its own `internal-error`),
 * the form goes through and a warning is logged at most once a minute: the rate limits still
 * hold, and an outage at Cloudflare shouldn't stop people logging in on event day. A "no" about
 * the answer itself, and Cloudflare telling us to slow down (429, which a flood of junk answers
 * could cause), are refused, so a flood can't switch the check off.
 *
 * @param {object} options
 * @param {string} options.siteKey
 * @param {string} options.secret From RMLIVE_TURNSTILE_SECRET only.
 * @param {string} options.baseDomain Answers must come from this domain or a host under it.
 * @param {{ warn: (msg: string, meta?: object) => void }} options.log
 * @param {typeof fetch} [options.fetch]
 * @param {number} [options.timeoutMs]
 * @param {() => number} [options.clock]
 * @returns {HumanCheck}
 */
export function createTurnstile({
  siteKey,
  secret,
  baseDomain,
  log,
  fetch: doFetch = fetch,
  timeoutMs = 5000,
  clock = Date.now,
}) {
  /** @param {string} host */
  const ours = (host) => host === baseDomain || host.endsWith(`.${baseDomain}`);
  let lastWarning = -Infinity;
  /** Cloudflare looks down: let the form through, and say so at most once a minute. */
  const outage = (/** @type {string} */ why) => {
    const now = clock();
    if (now - lastWarning >= 60_000) {
      lastWarning = now;
      log.warn(`Turnstile looks down (${why}); letting forms through`);
    }
    return true;
  };
  return {
    siteKey,
    async verify(token, ip) {
      if (!token || token.length > 2048) return false;
      const form = new URLSearchParams({ secret, response: token });
      if (ip) form.set('remoteip', ip);
      /** @type {Response} */
      let res;
      try {
        res = await doFetch(SITEVERIFY_URL, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        return outage(err instanceof Error ? err.name : 'no answer');
      }
      if (res.status === 429) return false;
      if (res.status >= 500) return outage(`HTTP ${res.status}`);
      /** @type {any} */
      let answer;
      try {
        answer = await res.json();
      } catch {
        return outage(`unreadable answer, HTTP ${res.status}`);
      }
      if (typeof answer?.success !== 'boolean') return outage('unreadable answer');
      if (!answer.success) {
        const codes = Array.isArray(answer['error-codes']) ? answer['error-codes'] : [];
        return codes.length > 0 && codes.every((c) => c === 'internal-error')
          ? outage('internal-error')
          : false;
      }
      // A good answer made on someone else's site with our key (keys are public) doesn't count.
      return typeof answer.hostname === 'string' && ours(answer.hostname.toLowerCase());
    },
  };
}

/**
 * Middleware that refuses a request without a good Turnstile answer in `X-Turnstile-Token`.
 * With no check configured (development, tests, a server without Cloudflare) it does nothing.
 * Each address may ask Cloudflare at most `perMinute` times a minute, so junk answers can't make
 * this server call Cloudflare without end.
 * @param {HumanCheck | null} check
 * @param {{ perMinute?: number, clock?: () => number }} [options]
 * @returns {import('express').RequestHandler}
 */
export function requireHuman(check, { perMinute = 30, clock = Date.now } = {}) {
  const limiter = createRateLimiter({ limit: perMinute, windowMs: 60_000, clock });
  return async (req, res, next) => {
    if (!check) return next();
    const gate = limiter.hit(req.ip ?? '');
    if (!gate.allowed) {
      const seconds = Math.ceil(gate.retryAfterMs / 1000);
      res.setHeader('Retry-After', String(seconds));
      return next(
        new HttpError('forbidden', `Too many tries. Try again in ${seconds} s.`, { status: 429 }),
      );
    }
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
