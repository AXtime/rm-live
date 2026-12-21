// SPDX-License-Identifier: AGPL-3.0-only

import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { createApp } from './app.js';
import { sessionStore } from './auth/sessions.js';
import { createTurnstile } from './auth/turnstile.js';
import { loadBackupKey } from './backups/crypto.js';
import { ConfigError, loadConfig } from './config.js';
import { MigrationError, migrate } from './db/migrate.js';
import { emailTokensRepo } from './db/repos/emailTokens.js';
import { linksRepo } from './db/repos/links.js';
import { loginHandoffsRepo } from './db/repos/loginHandoffs.js';
import { mailSendsRepo } from './db/repos/mailSends.js';
import { pushRepo } from './db/repos/push.js';
import { siteAdminLinksRepo } from './db/repos/siteAdminLinks.js';
import { usersRepo } from './db/repos/users.js';
import { DB_FILE_NAME, openDatabase } from './db/sqlite.js';
import { createLogger } from './log.js';
import { createMailer } from './mail/mailer.js';
import { withSendLog } from './mail/sendLog.js';
import { getSesAccount } from './mail/sesAccount.js';
import { everyDayAt, NO_SITE_ADMIN, runNightly } from './ops/nightly.js';
import { loadVapidKeys } from './push/vapid.js';
import { createWebPushSender } from './push/webPush.js';
import { attachSockets } from './realtime/sockets.js';
import { createPhotoStorage, createStorage } from './storage/storage.js';
import { VERSION } from './version.js';

/**
 * @typedef {object} RunningServer
 * @property {import('./config.js').Config} config
 * @property {import('./log.js').Logger} log
 * @property {import('./db/sqlite.js').Db} db
 * @property {import('./mail/mailer.js').Mailer} mailer
 * @property {http.Server} server
 * @property {number} port The port actually bound (useful when the config asks for 0).
 * @property {import('express').Express} app
 * @property {() => Promise<void>} stop Graceful shutdown.
 */

/**
 * Boot the server: config → logger → db + migrations → Express app → HTTP server → listen.
 *
 * @param {object} [options]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {string} [options.cwd]
 * @param {{ write: (line: string) => unknown } | null} [options.stdout]
 * @param {import('./mail/mailer.js').Mailer} [options.mailer] Replaces the configured mailer
 *   (tests pass the memory one).
 * @param {import('./push/webPush.js').PushSender} [options.pushSender] Replaces the web push
 *   sender (tests pass one that records what it would send).
 * @param {() => Promise<import('./mail/sesAccount.js').SesAccount>} [options.sesAccount] Replaces
 *   asking SES about the account (tests).
 * @param {import('./auth/turnstile.js').HumanCheck} [options.humanCheck] Replaces the Turnstile
 *   check (tests pass one that needs no network).
 * @returns {Promise<RunningServer>}
 */
export async function startServer({
  env = process.env,
  cwd = process.cwd(),
  stdout,
  mailer,
  pushSender,
  sesAccount,
  humanCheck,
} = {}) {
  const config = loadConfig({ env, cwd });
  const log = createLogger({
    level: config.logLevel,
    file: path.join(config.dataDir, 'logs', 'rmlive.log'),
    stdout,
  });
  log.info(`RM Live ${VERSION} starting on Node ${process.version}`, {
    dataDir: config.dataDir,
    baseDomain: config.baseDomain,
  });

  const dbPath = path.join(config.dataDir, DB_FILE_NAME);
  /** @type {import('./db/sqlite.js').Db | undefined} */
  let db;
  let schemaVersion;
  try {
    db = openDatabase(dbPath);
    ({ version: schemaVersion } = migrate(db, { log }));
  } catch (err) {
    log.error(`Cannot open the database ${dbPath}`, { err });
    db?.close();
    log.close();
    throw err;
  }
  const openDb = db;
  if (!usersRepo(openDb).siteAdminEmails().length) log.warn(NO_SITE_ADMIN);

  // Expired sessions and old email links are only removed on use; sweep the rest hourly.
  const sessions = sessionStore(openDb);
  const emailTokens = emailTokensRepo(openDb);
  const handoffs = loginHandoffsRepo(openDb);
  const purge = setInterval(
    () => {
      sessions.purgeExpired();
      emailTokens.purge(openDb.clock());
      handoffs.purge(openDb.clock());
      linksRepo(openDb).purge(openDb.clock());
      pushRepo(openDb).purge();
      siteAdminLinksRepo(openDb).purge(openDb.clock());
      mailSendsRepo(openDb).purge(openDb.clock());
    },
    60 * 60 * 1000,
  );
  purge.unref();

  // Every mail sent, by the app or the nightly job, is noted in the 90-day sends log (L27).
  const appMailer = withSendLog(
    mailer ??
      createMailer({
        transport: config.mailTransport,
        from: config.mailFrom,
        sesRegion: config.sesRegion,
        dataDir: config.dataDir,
        log,
      }),
    openDb,
    log,
  );
  const storage = createStorage(config);
  const photos = createPhotoStorage(config);
  if (!photos) log.warn('Photos are off: set RMLIVE_PHOTOS_BUCKET and RMLIVE_PHOTOS_URL');
  const backupKey = loadBackupKey(config);
  const vapidKeys = pushSender ? null : loadVapidKeys(config);
  if (!pushSender && !vapidKeys) {
    log.warn('Notifications are off: set RMLIVE_VAPID_PUBLIC_KEY and RMLIVE_VAPID_PRIVATE_KEY');
  }
  const sender =
    pushSender ??
    (vapidKeys
      ? createWebPushSender({
          keys: vapidKeys,
          // Push services contact this address if our messages cause them trouble.
          subject: config.contactEmail
            ? `mailto:${config.contactEmail}`
            : `https://live.${config.baseDomain}`,
          log,
        })
      : null);
  const check =
    humanCheck ??
    (config.turnstileSecret
      ? createTurnstile({
          siteKey: config.turnstileSiteKey,
          secret: config.turnstileSecret,
          baseDomain: config.baseDomain,
          log,
        })
      : null);
  if (!check)
    log.warn('Turnstile is off: set RMLIVE_TURNSTILE_SITE_KEY and RMLIVE_TURNSTILE_SECRET');
  const app = createApp({
    log,
    version: VERSION,
    baseDomain: config.baseDomain,
    trustProxy: config.trustProxy,
    publicScheme: config.publicScheme,
    publicPort: config.publicPort,
    db: openDb,
    mailer: appMailer,
    getDbInfo: () => ({ path: dbPath, schemaVersion }),
    serverInfo: { mailTransport: config.mailTransport, storageKind: config.storage },
    sesAccount:
      sesAccount ?? (config.mailTransport === 'ses' ? () => getSesAccount(config.sesRegion) : null),
    sourceUrl: config.sourceUrl,
    contactEmail: config.contactEmail,
    storage,
    backupKey,
    photos,
    photoQuotaBytes: config.photoQuotaGb * 2 ** 30,
    photoBackupQuotaBytes: config.photoBackupQuotaGb * 2 ** 30,
    pushSender: sender,
    humanCheck: check,
  });
  const server = http.createServer(app);
  const sockets = attachSockets(server, {
    db: openDb,
    hub: app.locals.hub,
    baseDomain: config.baseDomain,
    findClub: app.locals.findClub,
    log,
  });
  server.listen(config.port, config.host);
  try {
    await once(server, 'listening');
  } catch (err) {
    log.error(`Cannot listen on ${config.host}:${config.port}`, { err });
    clearInterval(purge);
    openDb.close();
    log.close();
    throw err;
  }
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());

  // In production (files in a bucket) copy the database there every night at 10:00 UTC, about
  // 2 or 3 AM on the US West Coast, and check the certificate (L10).
  const stopNightly =
    config.storage === 's3'
      ? everyDayAt(10, () =>
          runNightly({
            db: openDb,
            storage,
            photoFiles: photos?.files ?? null,
            key: backupKey,
            dataDir: config.dataDir,
            mailer: appMailer,
            log,
            certHost: config.publicScheme === 'https' ? `live.${config.baseDomain}` : null,
          }),
        )
      : () => {};

  let stopping;
  async function stop() {
    stopping ??= (async () => {
      log.info('Shutting down');
      clearInterval(purge);
      stopNightly();
      const closed = once(server, 'close');
      // Closing socket.io disconnects viewers and closes the HTTP server too.
      const socketsClosed = sockets.close();
      server.closeIdleConnections();
      // Give in-flight requests a moment, then drop whatever is left.
      const force = setTimeout(() => server.closeAllConnections(), 3000);
      force.unref();
      await closed;
      await socketsClosed;
      clearTimeout(force);
      // No more batches can arrive: let notifications already worked out finish before the
      // database closes.
      app.locals.notifier?.stop();
      await app.locals.notifier?.idle();
      openDb.close();
      log.info('Stopped');
      log.close();
    })();
    return stopping;
  }

  return { config, log, db: openDb, mailer: appMailer, app, server, port: address.port, stop };
}

/**
 * Starts the server for `npm start`, reporting startup problems.
 * @param {{ env?: Record<string, string | undefined>, cwd?: string }} [options]
 */
export async function main({ env = process.env, cwd = process.cwd() } = {}) {
  let running;
  try {
    running = await startServer({ env, cwd });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`Configuration problem: ${err.message}`);
    } else if (err instanceof MigrationError) {
      console.error(`Database problem: ${err.message}`);
    } else {
      console.error(err);
    }
    process.exitCode = 1;
    return;
  }
  const { config, log, port, stop } = running;
  const base = config.baseDomain;
  log.info(`RM Live is listening on ${config.host}:${port}`);
  if (base === 'localhost') {
    log.info(`  Platform: http://live.localhost:${port}  A club: http://<slug>.localhost:${port}`);
  }

  const onSignal = () => {
    stop().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
}

if (import.meta.main) {
  await main();
}
