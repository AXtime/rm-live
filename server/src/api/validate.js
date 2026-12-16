// SPDX-License-Identifier: AGPL-3.0-only
import * as v from 'valibot';
import { HttpError } from './errors.js';

/**
 * Parse a request body with a valibot schema, or throw a 400 `validation` error whose `fields`
 * maps each bad field (dot path) to its first message.
 * @template {v.GenericSchema} S
 * @param {S} schema
 * @param {unknown} body
 * @returns {v.InferOutput<S>}
 */
export function parseBody(schema, body) {
  const result = v.safeParse(schema, body ?? {});
  if (result.success) return result.output;
  /** @type {Record<string, string>} */
  const fields = {};
  for (const issue of result.issues) {
    const key = v.getDotPath(issue) ?? '_';
    fields[key] ??= issue.message;
  }
  throw new HttpError('validation', 'Please check the highlighted fields', { fields });
}

/** The header file uploads send instead of a JSON content type. */
export const UPLOAD_HEADER = 'x-rmlive-upload';

/**
 * Middleware that requires `Content-Type: application/json` on every write. Browsers can't send
 * that cross-site without a CORS preflight (which we never allow), so together with
 * SameSite=Lax cookies it blocks cross-site form posts (CSRF). File uploads
 * send the raw file with an `X-RMLive-Upload: 1` header instead: a custom header needs the same
 * preflight, so it protects them the same way. RM's pairing poll (`POST /link/poll`) with its
 * bearer poll secret passes too: RM 3.0.0-alpha.5 sends it with no body at all, which was refused
 * here, so its pairings never finished. A browser can't add an Authorization header cross-site
 * without the same preflight, and the poll uses no cookie.
 * @type {import('express').RequestHandler}
 */
export function requireJsonWrites(req, _res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.headers[UPLOAD_HEADER] === '1') return next();
  if (
    req.method === 'POST' &&
    req.path === '/link/poll' &&
    /^Bearer\s+\S/i.test(req.headers.authorization ?? '')
  ) {
    return next();
  }
  if (mediaType(req.headers['content-type']) !== 'application/json') {
    next(new HttpError('validation', 'Requests that change data must send JSON', { status: 415 }));
    return;
  }
  next();
}

/**
 * The media type of a Content-Type header, lower-cased and without parameters such as
 * `charset`, so `application/jsonp` or `application/json-seq` never pass for JSON.
 * @param {string | undefined} header
 * @returns {string}
 */
export function mediaType(header) {
  return (header ?? '').split(';', 1)[0].trim().toLowerCase();
}
