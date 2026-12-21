// SPDX-License-Identifier: AGPL-3.0-only

// Every network call from the web app goes through here .

/** An error response from the API: `{ error: { code, message, fields? } }`. */
export class ApiError extends Error {
  name = 'ApiError';

  /**
   * @param {number} status HTTP status, or 0 when the server couldn't be reached.
   * @param {string} code One of the API error codes, or 'network'.
   * @param {string} message
   * @param {Record<string, string>} [fields] Per-field validation messages.
   */
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Called on a 401; main.js sets it to end the session and return to the login page. */
let onUnauthorized = () => {};

/** @param {() => void} handler */
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

/**
 * @param {string} method
 * @param {string} path Relative to /api/v1, for example '/health'.
 * @param {unknown} [body]
 * @param {{ signal?: AbortSignal, fetch?: typeof fetch, file?: Blob, headers?: Record<string, string> }} [options]
 *   `file` sends a file as the raw body instead of JSON; `headers` adds request headers.
 * @returns {Promise<any>}
 */
export async function request(
  method,
  path,
  body,
  { signal, fetch: doFetch = fetch, file, headers = {} } = {},
) {
  /** @type {RequestInit} */
  const init = {
    method,
    signal,
    credentials: 'same-origin',
    headers: { ...headers, accept: 'application/json' },
  };
  // The site admin API sits behind Cloudflare Access on live.axti.me. When its sign-in has
  // lapsed, Access answers with a redirect to its login page, which fetch can't follow (another
  // site). Seen as such here, the page reloads so Access can ask for the code.
  if (path.startsWith('/admin')) init.redirect = 'manual';
  // Every write is JSON, even without a body: the server refuses other content types as a CSRF
  // guard.
  if (file) {
    // Uploads send the file itself; the custom header is the server's CSRF check for them.
    init.headers = {
      ...init.headers,
      'content-type': file.type || 'application/octet-stream',
      'x-rmlive-upload': '1',
    };
    init.body = file;
  } else {
    if (method !== 'GET') init.headers = { ...init.headers, 'content-type': 'application/json' };
    if (body !== undefined) init.body = JSON.stringify(body);
  }

  let res;
  /** @type {string} */
  let text;
  try {
    res = await doFetch(`/api/v1${path}`, init);
    if (res.type === 'opaqueredirect') {
      window.location.reload();
      throw networkError();
    }
    // Read the body inside the try: the connection can drop after the headers arrive.
    text = await res.text();
  } catch (err) {
    if (isAbort(err)) throw err;
    throw networkError();
  }

  const isJson = res.headers.get('content-type')?.includes('application/json');
  let data = null;
  if (isJson && text !== '') {
    try {
      data = JSON.parse(text);
    } catch {
      // A successful reply we can't read must not look like success with no data.
      if (res.ok) {
        throw new ApiError(res.status, 'internal', 'The server sent a reply that cannot be read.');
      }
    }
  }
  if (res.ok) return res.status === 204 ? null : data;

  if (res.status === 401) onUnauthorized();
  const error = data?.error;
  throw new ApiError(
    res.status,
    error?.code ?? 'internal',
    error?.message ?? `Request failed (${res.status})`,
    error?.fields,
  );
}

/** @param {unknown} err */
function isAbort(err) {
  return err instanceof DOMException && err.name === 'AbortError';
}

function networkError() {
  return new ApiError(0, 'network', 'Cannot reach RM Live. Check your internet connection.');
}

/** @typedef {{ signal?: AbortSignal, headers?: Record<string, string> }} RequestOptions */

/** @param {string} path @param {RequestOptions} [options] */
export const get = (path, options) => request('GET', path, undefined, options);
/** @param {string} path @param {unknown} [body] @param {RequestOptions} [options] */
export const post = (path, body, options) => request('POST', path, body, options);
/** @param {string} path @param {unknown} [body] @param {RequestOptions} [options] */
export const patch = (path, body, options) => request('PATCH', path, body, options);
/** @param {string} path @param {unknown} [body] @param {RequestOptions} [options] */
export const put = (path, body, options) => request('PUT', path, body, options);
/** @param {string} path @param {unknown} [body] @param {RequestOptions} [options] */
export const del = (path, body, options) => request('DELETE', path, body, options);
/**
 * Send a file as the raw request body.
 * @param {string} path
 * @param {Blob} file
 * @param {{ signal?: AbortSignal }} [options]
 */
export const upload = (path, file, options) =>
  request('POST', path, undefined, { ...options, file });
