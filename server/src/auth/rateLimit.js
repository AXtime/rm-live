// SPDX-License-Identifier: AGPL-3.0-only
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { HttpError } from '../api/errors.js';

/**
 * A fixed-window rate limiter per key (for example an IP address or an email), in memory. Used
 * for actions that send email (sign-up, resend, password reset), so nobody can use RM Live to
 * flood an inbox or run up the mail bill.
 *
 * @param {object} options
 * @param {number} options.limit Actions allowed per window.
 * @param {number} options.windowMs
 * @param {() => number} [options.clock]
 * @param {number} [options.maxEntries] Keys kept at most; the oldest are dropped first.
 */
export function createRateLimiter({ limit, windowMs, clock = Date.now, maxEntries = 10_000 }) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const windows = new Map();
  return {
    /**
     * Count one action for `key`.
     * @param {string} key
     * @returns {{ allowed: boolean, retryAfterMs: number }}
     */
    hit(key) {
      const now = clock();
      let entry = windows.get(key);
      if (!entry || entry.resetAt <= now) {
        windows.delete(key);
        while (windows.size >= maxEntries) {
          const oldest = windows.keys().next().value;
          if (oldest === undefined) break;
          windows.delete(oldest);
        }
        entry = { count: 0, resetAt: now + windowMs };
        windows.set(key, entry);
      }
      if (entry.count >= limit) return { allowed: false, retryAfterMs: entry.resetAt - now };
      entry.count++;
      return { allowed: true, retryAfterMs: 0 };
    },

    /**
     * Whether `key` has used up its window, without counting an action. With `hit` for
     * failures only, this limits failed tries and lets successful ones through.
     * @param {string} key
     * @returns {{ allowed: boolean, retryAfterMs: number }}
     */
    check(key) {
      const now = clock();
      const entry = windows.get(key);
      if (!entry || entry.resetAt <= now || entry.count < limit) {
        return { allowed: true, retryAfterMs: 0 };
      }
      return { allowed: false, retryAfterMs: entry.resetAt - now };
    },
  };
}

/**
 * Express middleware that limits requests per client address (express-rate-limit, which CodeQL
 * recognises), answering 429 in our error shape. For broad caps far above what a person or an
 * RM laptop sends, so one address can't flood the server; tighter limits per action stay with
 * `createRateLimiter`.
 *
 * @param {object} options
 * @param {number} options.limit Requests allowed per window.
 * @param {number} options.windowMs
 * @param {(req: import('express').Request) => string | null} [options.keyOf] A key to count the
 *   request under instead of its address (null: its address).
 * @param {boolean} [options.page] Answer with plain text, for a browser opening a page, rather
 *   than our JSON error.
 * @returns {import('express').RequestHandler}
 */
export function addressLimit({ limit, windowMs, keyOf, page = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => keyOf?.(req) ?? ipKeyGenerator(req.ip ?? ''),
    handler: (_req, res, next) => {
      if (!page) {
        next(new HttpError('validation', 'Too many requests. Wait a minute.', { status: 429 }));
        return;
      }
      res
        .status(429)
        .type('text/plain')
        .send('Too many requests from your network. Wait a minute and reload.\n');
    },
  });
}
