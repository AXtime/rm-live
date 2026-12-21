// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startServer } from '../../src/index.js';
import { createMailer } from '../../src/mail/mailer.js';

/**
 * Start the real server on a random localhost port with a temp data folder and a memory mailer.
 * The base domain is `axti.test`, so requests choose their site with the Host header (see
 * `apiClient`). One cleanup hook stops the server and then deletes the folder.
 *
 * @param {import('node:test').TestContext} t
 * @param {Record<string, string>} [env] Extra `RMLIVE_*` settings.
 * @param {{ pushSender?: import('../../src/push/webPush.js').PushSender, sesAccount?: () => Promise<any>, humanCheck?: import('../../src/auth/turnstile.js').HumanCheck }} [options]
 */
export async function startTestServer(t, env = {}, { pushSender, sesAccount, humanCheck } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'rmlive-server-'));
  const mailer = createMailer({
    transport: 'memory',
    from: 'test@axti.test',
    dataDir,
    log: /** @type {any} */ (null),
  });
  let running;
  try {
    running = await startServer({
      env: {
        RMLIVE_DATA_DIR: dataDir,
        RMLIVE_PORT: '0',
        RMLIVE_HOST: '127.0.0.1',
        RMLIVE_BASE_DOMAIN: 'axti.test',
        ...env,
      },
      stdout: null,
      mailer,
      pushSender,
      sesAccount,
      humanCheck,
    });
  } catch (err) {
    rmSync(dataDir, { recursive: true, force: true });
    throw err;
  }
  const server = running;
  t.after(async () => {
    await server.stop();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return {
    running: server,
    url: `http://127.0.0.1:${server.port}`,
    dataDir,
    /** Every mail sent so far. */
    sent: /** @type {import('../../src/mail/mailer.js').Mail[]} */ (mailer.sent),
  };
}

/**
 * The token in the last link sent to `to` whose path starts with `pathPrefix`.
 * @param {import('../../src/mail/mailer.js').Mail[]} sent
 * @param {string} to
 * @param {string} pathPrefix For example `/verify`.
 */
export function tokenFromMail(sent, to, pathPrefix) {
  for (const mail of [...sent].reverse()) {
    if (mail.to !== to) continue;
    const match = new RegExp(`${pathPrefix}\\?token=([A-Za-z0-9_-]{43})`).exec(mail.text);
    if (match) return match[1];
  }
  throw new Error(`No ${pathPrefix} link sent to ${to}`);
}
