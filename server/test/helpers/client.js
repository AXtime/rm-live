// SPDX-License-Identifier: AGPL-3.0-only
import { request as httpRequest } from 'node:http';

/**
 * A small API client for tests that keeps the session cookie like a browser would, and sends a
 * chosen Host header (fetch() can't), so tests can act on the platform or a club's subdomain.
 *
 * @param {string} baseUrl Server root, for example http://127.0.0.1:1234
 * @param {{ host?: string }} [options] Host header; default `live.axti.test`.
 */
export function apiClient(baseUrl, { host = 'live.axti.test' } = {}) {
  const base = new URL(baseUrl);
  /** @type {string | null} */
  let cookie = null;

  /**
   * @param {string} method
   * @param {string} path Relative to /api/v1.
   * @param {unknown} [body]
   * @param {Record<string, string>} [extraHeaders]
   * @returns {Promise<{ status: number, body: any, headers: import('node:http').IncomingHttpHeaders }>}
   */
  function request(method, path, body, extraHeaders = {}) {
    /** @type {Record<string, string>} */
    const headers = { host, ...extraHeaders };
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined) {
      headers['content-type'] = 'application/json';
      // Node doesn't chunk DELETE bodies, so without a length the server can't read them.
      headers['content-length'] = String(Buffer.byteLength(payload));
    }
    if (cookie) headers.cookie = cookie;
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        { hostname: base.hostname, port: base.port, path: `/api/v1${path}`, method, headers },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () => {
            const setCookie = res.headers['set-cookie']?.[0];
            if (setCookie) {
              const pair = setCookie.split(';')[0];
              cookie = pair.endsWith('=') ? null : pair;
            }
            let parsed = null;
            try {
              parsed = text ? JSON.parse(text) : null;
            } catch {
              parsed = text;
            }
            resolve({ status: res.statusCode ?? 0, body: parsed, headers: res.headers });
          });
        },
      );
      req.on('error', reject);
      req.end(payload);
    });
  }

  return {
    /** @param {string} path @param {Record<string, string>} [headers] */
    get: (path, headers) => request('GET', path, undefined, headers),
    /** @param {string} path @param {unknown} [body] @param {Record<string, string>} [headers] */
    post: (path, body, headers) => request('POST', path, body ?? {}, headers),
    /** @param {string} path @param {unknown} [body] */
    patch: (path, body) => request('PATCH', path, body ?? {}),
    /** @param {string} path @param {unknown} [body] @param {Record<string, string>} [headers] */
    put: (path, body, headers) => request('PUT', path, body ?? {}, headers),
    /** @param {string} path @param {unknown} [body] @param {Record<string, string>} [headers] */
    del: (path, body, headers) => request('DELETE', path, body ?? {}, headers),
    /** The current cookie pair, or null. */
    get cookie() {
      return cookie;
    },
    /** @param {string | null} value */
    set cookie(value) {
      cookie = value;
    },
  };
}
