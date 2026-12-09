// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as v from 'valibot';

export const CONFIG_FILE_NAME = 'rmlive.config.json';

export const LOG_LEVELS = /** @type {const} */ (['debug', 'info', 'warn', 'error']);

/**
 * @typedef {object} Config
 * @property {number} port TCP port the HTTP server listens on.
 * @property {string} host Address to bind. In production Caddy sits in front, so the default is
 *   the loopback address.
 * @property {string} dataDir Absolute path of the folder holding the database, logs and config.
 * @property {'debug'|'info'|'warn'|'error'} logLevel Lowest level that gets logged.
 * @property {string} baseDomain The domain clubs get subdomains of: `axti.me` in production,
 *   `localhost` in development (browsers resolve `*.localhost` to this machine).
 * @property {boolean} trustProxy True behind a reverse proxy on this machine (Caddy), so the
 *   client address and host come from its forwarded headers.
 */

/** Values written to a new config file on first run. The data dir is never stored in the file. */
export const DEFAULTS = Object.freeze({
  port: 3000,
  host: '127.0.0.1',
  logLevel: 'info',
  baseDomain: 'localhost',
  trustProxy: false,
});

const PortSchema = v.pipe(
  v.number('must be a number'),
  v.integer('must be a whole number'),
  v.minValue(0, 'must be between 0 and 65535 (0 picks any free port)'),
  v.maxValue(65535, 'must be between 0 and 65535 (0 picks any free port)'),
);

const DomainSchema = v.pipe(
  v.string('must be text'),
  v.toLowerCase(),
  v.regex(
    /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/,
    'must be a domain name such as axti.me or localhost',
  ),
);

const FileSchema = v.object({
  port: v.optional(PortSchema),
  host: v.optional(v.pipe(v.string('must be text'), v.nonEmpty('must not be empty'))),
  logLevel: v.optional(v.picklist(LOG_LEVELS, `must be one of ${LOG_LEVELS.join(', ')}`)),
  baseDomain: v.optional(DomainSchema),
  trustProxy: v.optional(v.boolean('must be true or false')),
});

/** Environment variable for each setting. */
const ENV_NAMES = {
  port: 'RMLIVE_PORT',
  host: 'RMLIVE_HOST',
  logLevel: 'RMLIVE_LOG_LEVEL',
  baseDomain: 'RMLIVE_BASE_DOMAIN',
  trustProxy: 'RMLIVE_TRUST_PROXY',
};

/** Thrown for any config problem; the message is written for the person running the server. */
export class ConfigError extends Error {
  name = 'ConfigError';
}

/**
 * Load the config: defaults, then `rmlive.config.json` in the data dir (created with defaults on
 * first run), then `RMLIVE_*` environment variables. Throws `ConfigError` with a readable message.
 *
 * @param {object} [options]
 * @param {Record<string, string | undefined>} [options.env] Environment, default `process.env`.
 * @param {string} [options.cwd] Folder that a relative data dir is resolved against.
 * @returns {Config}
 */
export function loadConfig({ env = process.env, cwd = process.cwd() } = {}) {
  const dataDir = path.resolve(cwd, env.RMLIVE_DATA_DIR || 'data');
  const file = path.join(dataDir, CONFIG_FILE_NAME);
  try {
    mkdirSync(dataDir, { recursive: true });
  } catch (err) {
    throw new ConfigError(`Cannot create the data folder ${dataDir}: ${errorMessage(err)}`);
  }
  if (!existsSync(file)) {
    writeFileSync(file, `${JSON.stringify(DEFAULTS, null, 2)}\n`);
  }

  let fromFile = {};
  try {
    fromFile = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ConfigError(`${file} is not valid JSON: ${errorMessage(err)}`);
  }
  const parsedFile = v.safeParse(FileSchema, fromFile);
  if (!parsedFile.success) {
    throw new ConfigError(`${file} has invalid settings:\n${describeIssues(parsedFile.issues)}`);
  }

  /** @type {Record<string, unknown>} */
  const fromEnv = {};
  for (const [key, name] of Object.entries(ENV_NAMES)) {
    const value = env[name];
    if (value === undefined || value === '') continue;
    if (key === 'port') fromEnv.port = /^\d+$/.test(value) ? Number(value) : value;
    else if (key === 'trustProxy') {
      fromEnv.trustProxy =
        value === 'true' || value === '1'
          ? true
          : value === 'false' || value === '0'
            ? false
            : value;
    } else fromEnv[key] = value;
  }
  const parsedEnv = v.safeParse(FileSchema, fromEnv);
  if (!parsedEnv.success) {
    throw new ConfigError(
      `Invalid environment variables:\n${describeIssues(parsedEnv.issues, ENV_NAMES)}`,
    );
  }

  return /** @type {Config} */ ({
    ...DEFAULTS,
    ...parsedFile.output,
    ...parsedEnv.output,
    dataDir,
  });
}

/**
 * @param {v.BaseIssue<unknown>[]} issues
 * @param {Record<string, string>} [names] Maps setting keys to the names shown to the user.
 */
function describeIssues(issues, names = {}) {
  return issues
    .map((issue) => {
      const key = v.getDotPath(issue) ?? '(root)';
      return `  - ${names[key] ?? key} ${issue.message}`;
    })
    .join('\n');
}

/** @param {unknown} err */
function errorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}
