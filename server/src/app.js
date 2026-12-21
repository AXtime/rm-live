// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import { authRouter } from './api/auth.js';
import { backupsRouter, clubBackupsRouter } from './api/backups.js';
import { CAPTURE_LIMITS, captureAdminRouter, capturesRouter } from './api/captures.js';
import { clubRouter } from './api/club.js';
import { clubAdminRouter } from './api/clubAdmin.js';
import { clubsRouter } from './api/clubs.js';
import { errorBody, HttpError } from './api/errors.js';
import { eventsRouter } from './api/events.js';
import { healthRouter } from './api/health.js';
import { ingestBodyParser, ingestRouter } from './api/ingest.js';
import { linkRouter } from './api/link.js';
import { liveRouter } from './api/live.js';
import { oldLinks, oldSiteRouter } from './api/oldSite.js';
import { photoAdminRouter } from './api/photoAdmin.js';
import { photoBackupsRouter } from './api/photoBackups.js';
import { photoFilesRouter, photosRouter } from './api/photos.js';
import { pushRouter } from './api/push.js';
import { reportsRouter } from './api/reports.js';
import { rm2Router } from './api/rm2.js';
import { siteRouter } from './api/site.js';
import { siteAccountsRouter } from './api/siteAccounts.js';
import { siteAdminRouter } from './api/siteAdmin.js';
import { siteClubsRouter } from './api/siteClubs.js';
import { siteMailRouter } from './api/siteMail.js';
import { siteStorageRouter } from './api/siteStorage.js';
import { standingsRouter } from './api/standings.js';
import { requireJsonWrites } from './api/validate.js';
import { liveClubKeyId } from './auth/clubKey.js';
import { loadSession, requireSameOrigin } from './auth/middleware.js';
import { addressLimit, createRateLimiter } from './auth/rateLimit.js';
import { createLoginThrottle } from './auth/throttle.js';
import { requireHuman } from './auth/turnstile.js';
import { createBackupStore } from './backups/store.js';
import { createClubDirectory } from './clubs/directory.js';
import { createKeySealer } from './clubs/seal.js';
import { createNotifier } from './push/notifier.js';
import { createHub } from './realtime/hub.js';
import { tenantFromHost } from './tenant/host.js';

/** Where the project's source is published. */
export const DEFAULT_SOURCE_URL = 'https://github.com/AXtime/rm-live';

/** Where `npm run build` puts the web app. */
export const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

// Only our own origin: the web app bundles its own fonts and icons and loads nothing from
// outside hosts. 'self' covers same-origin WebSocket connections for socket.io, and data: images
// cover small assets that Vite inlines. Posted RM 2.3 reports are served under their own
// sandbox policy instead (api/reports.js), in a sandboxed frame.
/** The POST routes that need a Turnstile answer when Turnstile is on. */
export const HUMAN_CHECKED_ROUTES = [
  '/auth/signup',
  '/auth/login',
  '/auth/password-reset',
  '/auth/claim-account',
  '/club/invitations/accept-new',
];

// Turnstile's script and its frame, allowed only when it is on.
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// The embed pages on a club's address (/embed, /embed/e/<event>) are made to be framed by the
// club's own website, which can be anywhere. They are read-only and show only public results,
// and the session cookie is SameSite=Lax, so a framing site never acts as a signed-in person.
const EMBED_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY.replace(
  "frame-ancestors 'self'",
  'frame-ancestors *',
);

/**
 * The policy with the photo host's origin allowed for images (L19), when photos are on.
 * @param {string} policy
 * @param {unknown} photoOrigin
 */
const withPhotoHost = (policy, photoOrigin) =>
  typeof photoOrigin === 'string' && photoOrigin
    ? policy.replace("img-src 'self' data:", `img-src 'self' data: ${photoOrigin}`)
    : policy;
/**
 * The policy with Turnstile's script and frame allowed, when Turnstile is on. It goes on every
 * page because the web app is one page whose routes change in the browser (from results to log
 * in) without a new response. The embed pages have no forms, so their policy never gets it.
 * @param {string} policy
 * @param {unknown} humanCheck
 */
const withHumanCheck = (policy, humanCheck) =>
  humanCheck
    ? `${policy}; script-src 'self' ${TURNSTILE_ORIGIN}; frame-src 'self' ${TURNSTILE_ORIGIN}`
    : policy;
// Exactly the two embed routes (an event address as in api/schemas/events.js), nothing under them.
const EMBED_PATH = /^\/embed(?:\/e\/[a-z0-9]+(?:-[a-z0-9]+)*)?\/?$/;

/**
 * Build the Express app. It does not listen; `index.js` (or a test) does that.
 *
 * @param {object} deps
 * @param {import('./log.js').Logger} deps.log
 * @param {string} deps.version
 * @param {string} deps.baseDomain Clubs are served at `<slug>.<baseDomain>`.
 * @param {boolean} [deps.trustProxy] Behind Caddy on the same machine.
 * @param {'http' | 'https'} [deps.publicScheme] How browsers reach the site.
 * @param {number} [deps.publicPort] Port in emailed links; 0 for the scheme's default.
 * @param {import('./db/sqlite.js').Db} [deps.db] Without it, only health, site and static files
 *   are served (for tests of the HTTP plumbing).
 * @param {import('./mail/mailer.js').Mailer} [deps.mailer] Needed with `db`.
 * @param {() => number} [deps.clock] Epoch ms.
 * @param {() => import('./api/health.js').DbInfo | null} [deps.getDbInfo]
 * @param {(slug: string) => import('./tenant/host.js').TenantClub | null} [deps.findClub]
 *   Looks a club up by slug. With `db`, the clubs table is used instead.
 * @param {string} [deps.sourceUrl] Where the source is published (linked from every page).
 * @param {string} [deps.contactEmail] Shown on the privacy page.
 * @param {import('./storage/storage.js').Storage} [deps.storage] Where files go; needed for RM 2.3's
 *   posted reports.
 * @param {Buffer} [deps.backupKey] The key backups are encrypted with; with storage, turns on
 *   cloud backups.
 * @param {import('./storage/storage.js').PhotoStorage | null} [deps.photos] Where public photo
 *   files from RM go (L18); without it, live doesn't offer the `photos` capability.
 * @param {number} [deps.photoQuotaBytes] Most photo bytes one club may keep.
 * @param {number} [deps.photoBackupQuotaBytes] Most photo backup bytes one club may keep (L21).
 * @param {string} [deps.webDist] Folder with the built web app.
 * @param {import('./push/webPush.js').PushSender | null} [deps.pushSender] Sends notifications
 *   to followed drivers' browsers (A1); without it they are off.
 * @param {{ mailTransport: 'log' | 'memory' | 'ses', storageKind: 'disk' | 's3' }} [deps.serverInfo]
 * @param {(() => Promise<import('./mail/sesAccount.js').SesAccount>) | null} [deps.sesAccount] Asks SES
 *   about the sending account (L27), with `ses` mail.
 *   How the server is set up, for the site admin's Overview (L23).
 * @param {import('./auth/turnstile.js').HumanCheck | null} [deps.humanCheck] Cloudflare Turnstile in
 *   front of the forms that send email or try passwords; without it they have no such check.
 * @param {(api: import('express').Router) => void} [deps.mountApi] Hook for later chunks and tests
 *   to add routes under `/api/v1`.
 * @returns {import('express').Express}
 */
export function createApp({
  log,
  version,
  baseDomain,
  trustProxy = false,
  publicScheme = 'http',
  publicPort = 0,
  db,
  mailer,
  clock = Date.now,
  getDbInfo = () => null,
  serverInfo = { mailTransport: 'log', storageKind: 'disk' },
  sesAccount = null,
  findClub = () => null,
  webDist = DEFAULT_WEB_DIST,
  sourceUrl = DEFAULT_SOURCE_URL,
  contactEmail = '',
  storage,
  backupKey,
  photos = null,
  photoQuotaBytes = 50 * 2 ** 30,
  photoBackupQuotaBytes = 100 * 2 ** 30,
  pushSender = null,
  humanCheck = null,
  mountApi,
}) {
  const startedAt = clock();
  const app = express();
  app.disable('x-powered-by');
  // Only the proxy on this machine is trusted to say who the client is.
  app.set('trust proxy', trustProxy ? 'loopback' : false);

  const directory = db ? createClubDirectory(db) : null;
  // Event updates from ingest to the live pages (attached to the HTTP server in index.js).
  const hub = createHub();
  app.locals.hub = hub;
  app.locals.findClub = directory ? directory.find : findClub;
  app.locals.directory = directory;
  app.locals.storage = storage;
  app.locals.humanCheck = humanCheck;
  app.use(securityHeaders);
  // API calls count toward one cap per address (`API_LIMIT`), checked before any other work.
  // RM's calls with a live club key count per key instead, so spectators sharing the RM laptop's
  // address (event Wi-Fi, carrier NAT) never use up its room.
  const keyOf = db
    ? (/** @type {import('express').Request} */ req) => {
        const id = liveClubKeyId(db, req);
        return id === null ? null : `club-key:${id}`;
      }
    : undefined;
  app.use('/api', addressLimit({ ...API_LIMIT, keyOf }));
  app.use(tenantFromHost({ baseDomain, findClub: directory ? directory.find : findClub }));
  app.use(embedHeaders);
  app.use(compression());
  app.use((req, res, next) => {
    const start = performance.now();
    res.on('finish', () => {
      const ms = Math.round(performance.now() - start);
      log.debug(`${req.method} ${req.hostname} ${logPath(req)} ${res.statusCode} ${ms}ms`);
    });
    next();
  });

  const port = publicPort ? `:${publicPort}` : '';
  /** @param {string} path */
  const platformUrl = (path) => `${publicScheme}://live.${baseDomain}${port}${path}`;
  // Photo files (L19): their own host (photos.axti.me), or with disk storage this server's
  // platform host, which alone serves them; club pages load them from there.
  const photoUrl = photos
    ? (/** @type {string} */ key) =>
        photos.servedHere ? platformUrl(photos.url(key)) : photos.url(key)
    : null;
  if (photoUrl) {
    const origin = new URL(photoUrl('p/x.jpg')).origin;
    app.locals.photoOrigin = origin;
  }
  /** @type {import('./api/clubs.js').Urls} */
  const urls = {
    platform: platformUrl,
    club: (slug, path) => `${publicScheme}://${slug}.${baseDomain}${port}${path}`,
    clubHost: (slug) => `${slug}.${baseDomain}`,
  };
  // A club's old address (L25) sends pages and reads to its new one, path and query kept, so
  // shared links and bookmarks keep working. Writes still get the 404 below. A 302, not a 301:
  // browsers keep a 301 for good, and a club may move back to an old address.
  app.use((req, res, next) => {
    if (req.tenant?.kind !== 'unknown-club' || (req.method !== 'GET' && req.method !== 'HEAD')) {
      return next();
    }
    const to = directory?.movedTo(req.tenant.slug);
    if (!to) return next();
    res.redirect(302, urls.club(to, req.originalUrl));
  });
  const api = express.Router();
  const ingestLimit = createRateLimiter({ limit: 600, windowMs: 60 * 1000, clock });
  const backups =
    db && storage && backupKey
      ? createBackupStore({ db, storage, key: backupKey, log })
      : undefined;
  if (db) api.use(ingestBodyParser({ db, ingestLimit }));
  // RM 3's backup calls send the raw file, so they come before the JSON parser.
  if (db && backups) api.use(backupsRouter({ db, store: backups, ingestLimit }));
  if (db && photos) {
    api.use(photosRouter({ db, photos, quotaBytes: photoQuotaBytes, ingestLimit, hub }));
  }
  // Photo backups (L21) need the private storage and the backup key, as cloud backups do.
  const photoBackups = Boolean(db && storage && backupKey);
  if (db && storage && backupKey) {
    api.use(
      photoBackupsRouter({
        db,
        storage,
        key: backupKey,
        quotaBytes: photoBackupQuotaBytes,
        ingestLimit,
      }),
    );
  }
  // Timer captures from RM's timer test (L33): sent by an RM paired with a club (its key), kept
  // in the private storage encrypted with the backup key, as cloud backups are. The raw zip,
  // before the JSON parser.
  const captures = db && storage && backupKey ? { db, storage, key: backupKey } : null;
  if (captures) {
    api.use(
      capturesRouter({
        ...captures,
        addressLimit: createRateLimiter({
          limit: CAPTURE_LIMITS.perAddressPerHour,
          windowMs: 60 * 60 * 1000,
          clock,
        }),
        clubLimit: createRateLimiter({
          limit: CAPTURE_LIMITS.perClubPerHour,
          windowMs: 60 * 60 * 1000,
          clock,
        }),
      }),
    );
  }
  api.use(express.json({ limit: '1mb' }));
  api.use(requireJsonWrites);
  api.use(healthRouter({ version, clock, startedAt, getDbInfo }));
  api.use(
    siteRouter({
      version,
      sourceUrl,
      contactEmail,
      platformHome: platformUrl('/'),
      humanCheckSiteKey: humanCheck?.siteKey ?? '',
    }),
  );
  if (db) {
    if (!mailer) throw new Error('createApp needs a mailer with a database');
    const secure = publicScheme === 'https';
    const day = 24 * 60 * 60 * 1000;
    api.use(requireSameOrigin);
    api.use(loadSession(db, { secure }));
    // The forms a script would use to flood inboxes or guess passwords need a person (Turnstile).
    api.post(HUMAN_CHECKED_ROUTES, requireHuman(humanCheck));
    api.use(
      authRouter({
        db,
        mailer,
        platformUrl,
        secure,
        loginThrottle: createLoginThrottle({ clock }),
        mailLimits: {
          byIp: createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000, clock }),
          byEmail: createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000, clock }),
        },
        log,
      }),
    );
    const clubDirectory = /** @type {import('./clubs/directory.js').ClubDirectory} */ (directory);
    // RM 3 keys are kept sealed too (L12), so a club's next computer can get the same key.
    const sealer = backupKey ? createKeySealer(backupKey) : null;
    api.use(
      clubsRouter({
        db,
        mailer,
        urls,
        directory: clubDirectory,
        registerLimit: createRateLimiter({ limit: 5, windowMs: day, clock }),
        log,
        sealer,
      }),
    );
    api.use(
      clubRouter({
        db,
        mailer,
        urls,
        secure,
        inviteLimit: createRateLimiter({ limit: 50, windowMs: day, clock }),
        acceptLimit: createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000, clock }),
        log,
        sealer,
      }),
    );
    api.use(clubAdminRouter({ db, storage, hub, mailer, urls, directory: clubDirectory, log }));
    api.use(
      photoAdminRouter({
        db,
        hub,
        mailer,
        urls,
        log,
        photoUrl,
        photoFiles: photos?.files ?? null,
        quotaBytes: photoQuotaBytes,
        backupQuotaBytes: photoBackups ? photoBackupQuotaBytes : null,
        reportLimit: createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000, clock }),
      }),
    );
    api.use(
      oldSiteRouter({
        db,
        mailer,
        urls,
        directory: clubDirectory,
        claimLimit: createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000, clock }),
        log,
        hub,
        sealer,
      }),
    );
    if (sealer) {
      api.use(
        linkRouter({
          db,
          mailer,
          urls,
          sealer,
          log,
          directory: clubDirectory,
          limits: {
            start: createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000, clock }),
            redeem: createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000, clock }),
            lookup: createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000, clock }),
            oldKey: createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000, clock }),
          },
        }),
      );
    }
    api.use(siteAccountsRouter({ db, mailer, urls, log }));
    api.use(siteClubsRouter({ db, mailer, urls, directory: clubDirectory, hub, log }));
    api.use(siteMailRouter({ db, transport: serverInfo.mailTransport, sesAccount, log }));
    api.use(
      siteStorageRouter({
        db,
        storage,
        photoFiles: photos?.files ?? null,
        photoQuotaBytes,
        photoBackupQuotaBytes: photoBackups ? photoBackupQuotaBytes : null,
        log,
      }),
    );
    api.use(
      siteAdminRouter({
        db,
        mailer,
        urls,
        directory: clubDirectory,
        storage,
        photoFiles: photos?.files ?? null,
        log,
        hub,
        server: {
          version,
          startedAt,
          clock,
          getDbInfo,
          ...serverInfo,
          photosOn: Boolean(photos),
        },
      }),
    );
    if (captures) api.use(captureAdminRouter(captures));
    api.use(ingestRouter({ db, urls, ingestLimit, hub, photos: Boolean(photos), photoBackups }));
    api.use(standingsRouter({ db, urls, ingestLimit }));
    api.use(eventsRouter({ db, photoUrl }));
    api.use(reportsRouter({ db, storage }));
    api.use(liveRouter({ db, urls }));
    api.use(
      pushRouter({
        db,
        sender: pushSender,
        registerLimit: createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000, clock }),
      }),
    );
    // Followed drivers hear about their runs once each batch is committed (A1).
    if (pushSender) {
      app.locals.notifier = createNotifier({
        db,
        hub,
        sender: pushSender,
        clubUrl: urls.club,
        log,
      });
    }
    if (backups) {
      api.use(
        clubBackupsRouter({
          db,
          store: backups,
          claimLimit: createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000, clock }),
          mailer,
          urls,
          log,
        }),
      );
    }
  }
  mountApi?.(api);
  app.use('/api/v1', api);

  // RM 2.3's calls, at the paths it uses (L4, D-02).
  if (db) app.use('/api', rm2Router({ db, ingestLimit, hub, log, storage, backups, urls }));

  // Anything else under /api is an unknown endpoint, never the SPA.
  app.use('/api', (_req, _res, next) => {
    next(new HttpError('not_found', 'No such API endpoint'));
  });

  if (photos?.servedHere) app.use(photoFilesRouter(photos));
  if (db) app.use(oldLinks(db, urls));
  mountWebApp(app, webDist);

  app.use(
    /**
     * @param {unknown} err
     * @param {import('express').Request} req
     * @param {import('express').Response} res
     * @param {import('express').NextFunction} next
     */
    (err, req, res, next) => {
      const { status, body } = toErrorResponse(err);
      if (status >= 500) {
        log.error(`${req.method} ${logPath(req)} failed`, { err });
      }
      if (res.headersSent) {
        next(err);
        return;
      }
      res.status(status).json(body);
    },
  );

  return app;
}

/**
 * Caps per client address, far above what a person, a club's RM or a busy event sends (the
 * load test, ten clubs sending every second from one address, stays well under), so a single
 * address can't flood the server. Behind the proxy, the address is the visitor's (`trustProxy`);
 * many people can still share one (carrier NAT, event Wi-Fi), hence the room.
 */
const API_LIMIT = { limit: 2400, windowMs: 60 * 1000 };
const PAGE_LIMIT = { limit: 1200, windowMs: 60 * 1000 };

/**
 * Serve the built SPA: hashed files under /assets are cached for a year, everything else is
 * revalidated, and unknown GET paths fall back to index.html so Vue Router can handle them. On a
 * club subdomain that no club uses, the page still loads (to say so) but with a 404 status and
 * `noindex`, so typos and probes never become indexed pages.
 *
 * @param {import('express').Express} app
 * @param {string} webDist
 */
function mountWebApp(app, webDist) {
  const indexHtml = path.join(webDist, 'index.html');
  const serveStatic = express.static(webDist, {
    index: false,
    setHeaders(res, filePath) {
      const relative = path.relative(webDist, filePath).split(path.sep).join('/');
      res.setHeader(
        'Cache-Control',
        relative.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });
  app.use((req, res, next) => {
    // An unknown club's address gets no page with a 200, even when /index.html is asked for by
    // name: the fallback below answers it with a 404 and noindex.
    if (req.tenant?.kind === 'unknown-club' && req.path.endsWith('.html')) return next();
    serveStatic(req, res, next);
  });
  // The page itself (not its hashed files) is read from disk on each visit, so it has a cap too.
  app.use(addressLimit({ ...PAGE_LIMIT, page: true }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!existsSync(indexHtml)) {
      res
        .status(503)
        .type('text/plain')
        .send('The web app is not built. Run "npm run build", or use "npm run dev".\n');
      return;
    }
    if (req.tenant?.kind === 'unknown-club') {
      res.status(404).setHeader('X-Robots-Tag', 'noindex');
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexHtml);
  });
}

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Content-Security-Policy',
    withHumanCheck(
      withPhotoHost(CONTENT_SECURITY_POLICY, req.app.locals.photoOrigin),
      req.app.locals.humanCheck,
    ),
  );
  next();
}

/**
 * Once the host is known: a club's embed pages may be framed by any site.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function embedHeaders(req, res, next) {
  if (req.tenant?.kind === 'club' && EMBED_PATH.test(req.path)) {
    res.removeHeader('X-Frame-Options');
    res.setHeader(
      'Content-Security-Policy',
      withPhotoHost(EMBED_CONTENT_SECURITY_POLICY, req.app.locals.photoOrigin),
    );
  }
  next();
}

/**
 * Map any thrown value to a status and the API error body. Never includes a stack trace.
 * @param {any} err
 * @returns {{ status: number, body: ReturnType<typeof errorBody> }}
 */
export function toErrorResponse(err) {
  if (err instanceof HttpError) {
    return { status: err.status, body: errorBody(err.code, err.message, err.fields) };
  }
  // Errors raised by express.json() carry a `type`.
  if (err?.type === 'entity.parse.failed') {
    return { status: 400, body: errorBody('validation', 'Request body is not valid JSON') };
  }
  if (err?.type === 'entity.too.large') {
    return { status: 413, body: errorBody('validation', 'Request body is too large') };
  }
  if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
    return { status: err.status, body: errorBody('validation', 'Bad request') };
  }
  return { status: 500, body: errorBody('internal', 'Something went wrong on the server') };
}

/**
 * The request path for logs, without its query string: it can hold names, emails and (from
 * RM 2.3) cloud keys, none of which belong in logs.
 * @param {import('express').Request} req
 * @returns {string}
 */
export function logPath(req) {
  const [path, query] = req.originalUrl.split('?', 2);
  return query === undefined ? path : `${path}?…`;
}
