// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
 * @property {'http'|'https'} publicScheme How browsers reach the site; `https` also makes the
 *   session cookie Secure.
 * @property {number} publicPort The port in links sent by email; 0 for the scheme's default
 *   (production), the web port (5180) under `npm run dev`.
 * @property {'log'|'ses'} mailTransport `log` writes mail to `<dataDir>/mail/` (development);
 *   `ses` sends through Amazon SES (production).
 * @property {string} mailFrom The From address.
 * @property {string} sesRegion The AWS region of the SES account.
 * @property {string} sourceUrl Where the source of the running version is published. The
 *   AGPL asks anyone running a changed copy for others to offer its source, so the site links
 *   here; point it at your fork if you change the code.
 * @property {string} contactEmail Where people write about their data or the site, shown on the
 *   privacy page; '' shows none.
 * @property {'disk'|'s3'} storage Where files (posted reports, later backups) are kept: `disk`
 *   under `<dataDir>/files` (development), or an S3-compatible bucket (production).
 * @property {string} storageBucket The bucket, for `s3`.
 * @property {string} storageRegion The bucket's region (`auto` for Cloudflare R2).
 * @property {string} storageEndpoint The S3 endpoint for a service other than AWS (R2), or ''.
 *   Credentials come from the standard AWS variables or files, never from this config.
 * @property {string} photosBucket The bucket for public photo files (L18), for `s3`: served to
 *   the public from photosUrl, so it holds nothing else. Empty with `s3`: photos are off.
 * @property {string} photosUrl The public address of photosBucket (`https://photos.axti.me`),
 *   or '' (with `disk`, files are served by this server under `/photo-files/`).
 * @property {number} photoQuotaGb Most photo files one club may keep, in GB.
 * @property {number} photoBackupQuotaGb Most photo backups (originals, L21) one club may keep, in GB.
 * @property {string} backupKey The key backups are encrypted with: 32 bytes in base64, from
 *   RMLIVE_BACKUP_KEY only (never the config file). Required with `s3` storage; with `disk`, a
 *   key is made in `<dataDir>/backup.key` when it is not set.
 * @property {string} vapidPublicKey The VAPID public key web push notifications are sent with
 *   (base64url), from RMLIVE_VAPID_PUBLIC_KEY only. Set with vapidPrivateKey, or neither: with
 *   `disk` a pair is then made in `<dataDir>/vapid.json`, and with `s3` notifications are off.
 * @property {string} vapidPrivateKey Its private key, from RMLIVE_VAPID_PRIVATE_KEY only.
 * @property {string} turnstileSiteKey The Cloudflare Turnstile widget's site key, from
 *   RMLIVE_TURNSTILE_SITE_KEY only. Set with turnstileSecret, or neither: with neither, the
 *   sign-up, log in and reset forms have no Turnstile check (development, tests).
 * @property {string} turnstileSecret Its secret key, from RMLIVE_TURNSTILE_SECRET only.
 */

/** Values written to a new config file on first run. The data dir is never stored in the file. */
export const DEFAULTS = Object.freeze({
  port: 3000,
  host: '127.0.0.1',
  logLevel: 'info',
  baseDomain: 'localhost',
  trustProxy: false,
  publicScheme: 'http',
  publicPort: 0,
  mailTransport: 'log',
  mailFrom: 'RM Live <no-reply@axti.me>',
  sesRegion: 'us-west-2',
  sourceUrl: 'https://github.com/AXtime/rm-live',
  contactEmail: '',
  storage: 'disk',
  storageBucket: '',
  storageRegion: 'us-west-2',
  storageEndpoint: '',
  photosBucket: '',
  photosUrl: '',
  photoQuotaGb: 50,
  photoBackupQuotaGb: 100,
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
  publicScheme: v.optional(v.picklist(['http', 'https'], 'must be http or https')),
  publicPort: v.optional(PortSchema),
  mailTransport: v.optional(v.picklist(['log', 'ses'], 'must be log or ses')),
  mailFrom: v.optional(v.pipe(v.string('must be text'), v.trim(), v.nonEmpty('must not be empty'))),
  sesRegion: v.optional(
    v.pipe(v.string('must be text'), v.regex(/^[a-z]{2}(-[a-z]+)+-\d$/, 'must be an AWS region')),
  ),
  sourceUrl: v.optional(
    v.pipe(v.string('must be text'), v.regex(/^https:\/\/\S+$/, 'must be an https:// address')),
  ),
  contactEmail: v.optional(
    v.pipe(
      v.string('must be text'),
      v.regex(/^([^\s@]+@[^\s@]+\.[^\s@]+)?$/, 'must be an email address'),
    ),
  ),
  storage: v.optional(v.picklist(['disk', 's3'], 'must be disk or s3')),
  storageBucket: v.optional(
    v.pipe(
      v.string('must be text'),
      v.regex(/^([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])?$/, 'must be a bucket name'),
    ),
  ),
  storageRegion: v.optional(
    v.pipe(
      v.string('must be text'),
      v.regex(/^(auto|[a-z]{2}(-[a-z]+)+-\d)$/, 'must be a region or auto'),
    ),
  ),
  storageEndpoint: v.optional(
    v.pipe(v.string('must be text'), v.regex(/^(https:\/\/\S+)?$/, 'must be an https:// address')),
  ),
  photosBucket: v.optional(
    v.pipe(
      v.string('must be text'),
      v.regex(/^([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])?$/, 'must be a bucket name'),
    ),
  ),
  photosUrl: v.optional(
    v.pipe(
      v.string('must be text'),
      v.regex(/^(https:\/\/[^\s/]+)?$/, 'must be an https:// address with no path'),
    ),
  ),
  photoQuotaGb: v.optional(
    v.pipe(v.number('must be a number'), v.integer('must be a whole number'), v.minValue(1)),
  ),
  photoBackupQuotaGb: v.optional(
    v.pipe(v.number('must be a number'), v.integer('must be a whole number'), v.minValue(1)),
  ),
});

/** Environment variable for each setting. */
const ENV_NAMES = {
  port: 'RMLIVE_PORT',
  host: 'RMLIVE_HOST',
  logLevel: 'RMLIVE_LOG_LEVEL',
  baseDomain: 'RMLIVE_BASE_DOMAIN',
  trustProxy: 'RMLIVE_TRUST_PROXY',
  publicScheme: 'RMLIVE_PUBLIC_SCHEME',
  publicPort: 'RMLIVE_PUBLIC_PORT',
  mailTransport: 'RMLIVE_MAIL_TRANSPORT',
  mailFrom: 'RMLIVE_MAIL_FROM',
  sesRegion: 'RMLIVE_SES_REGION',
  sourceUrl: 'RMLIVE_SOURCE_URL',
  contactEmail: 'RMLIVE_CONTACT_EMAIL',
  storage: 'RMLIVE_STORAGE',
  storageBucket: 'RMLIVE_STORAGE_BUCKET',
  storageRegion: 'RMLIVE_STORAGE_REGION',
  storageEndpoint: 'RMLIVE_STORAGE_ENDPOINT',
  photosBucket: 'RMLIVE_PHOTOS_BUCKET',
  photosUrl: 'RMLIVE_PHOTOS_URL',
  photoQuotaGb: 'RMLIVE_PHOTO_QUOTA_GB',
  photoBackupQuotaGb: 'RMLIVE_PHOTO_BACKUP_QUOTA_GB',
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
  // `wx` writes the defaults only if there's no file yet, in one step (no check-then-write race).
  try {
    writeFileSync(file, `${JSON.stringify(DEFAULTS, null, 2)}\n`, { flag: 'wx' });
  } catch (err) {
    if (/** @type {any} */ (err)?.code !== 'EEXIST') {
      throw new ConfigError(`Cannot write ${file}: ${errorMessage(err)}`);
    }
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
    if (['port', 'publicPort', 'photoQuotaGb', 'photoBackupQuotaGb'].includes(key)) {
      fromEnv[key] = /^\d+$/.test(value) ? Number(value) : value;
    } else if (key === 'trustProxy') {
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

  const config = /** @type {Config} */ ({
    ...DEFAULTS,
    ...parsedFile.output,
    ...parsedEnv.output,
    dataDir,
    backupKey: env.RMLIVE_BACKUP_KEY ?? '',
    vapidPublicKey: env.RMLIVE_VAPID_PUBLIC_KEY ?? '',
    vapidPrivateKey: env.RMLIVE_VAPID_PRIVATE_KEY ?? '',
    turnstileSiteKey: env.RMLIVE_TURNSTILE_SITE_KEY ?? '',
    turnstileSecret: env.RMLIVE_TURNSTILE_SECRET ?? '',
  });
  if (!config.turnstileSiteKey !== !config.turnstileSecret) {
    throw new ConfigError(
      'Set both RMLIVE_TURNSTILE_SITE_KEY and RMLIVE_TURNSTILE_SECRET, or neither',
    );
  }
  if (!config.vapidPublicKey !== !config.vapidPrivateKey) {
    throw new ConfigError(
      'Set both RMLIVE_VAPID_PUBLIC_KEY and RMLIVE_VAPID_PRIVATE_KEY, or neither (npm run push:keys makes a pair)',
    );
  }
  if (config.storage === 's3' && !config.storageBucket) {
    throw new ConfigError('storage is s3, so storageBucket (RMLIVE_STORAGE_BUCKET) must be set');
  }
  if (config.backupKey && Buffer.from(config.backupKey, 'base64').length !== 32) {
    throw new ConfigError('RMLIVE_BACKUP_KEY must be 32 bytes in base64');
  }
  if (config.storage === 's3' && !config.backupKey) {
    throw new ConfigError(
      'storage is s3, so RMLIVE_BACKUP_KEY must be set (32 bytes in base64) to encrypt backups',
    );
  }
  return config;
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
