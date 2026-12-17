// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @typedef {object} Mail
 * @property {string} to
 * @property {string} subject
 * @property {string} text Plain text body.
 * @property {string} [kind] Which template made it, for the 90-day sends log (L27); never sent.
 */

/**
 * @typedef {object} Mailer
 * @property {(mail: Mail) => Promise<void>} send Throws when the mail could not be handed over.
 * @property {Mail[]} [sent] The `memory` transport keeps every mail here, for tests.
 */

/**
 * Create the mailer for the configured transport:
 * - `log` (development): writes each mail to `<dataDir>/mail/` and logs where, so links can be
 *   followed without a mail service.
 * - `memory` (tests): keeps mails in `sent`.
 * - `ses` (production): sends through Amazon SES. Credentials come from the usual AWS settings
 *   (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in the service's environment), never from
 *   this repo.
 *
 * @param {object} options
 * @param {'log' | 'memory' | 'ses'} options.transport
 * @param {string} options.from For example `RM Live <no-reply@axti.me>`.
 * @param {string} options.dataDir
 * @param {import('../log.js').Logger} options.log
 * @param {string} [options.sesRegion]
 * @param {() => number} [options.clock]
 * @returns {Mailer}
 */
export function createMailer({
  transport,
  from,
  dataDir,
  log,
  sesRegion = 'us-west-2',
  clock = Date.now,
}) {
  if (transport === 'memory') {
    /** @type {Mail[]} */
    const sent = [];
    return {
      sent,
      async send(mail) {
        sent.push({ ...mail });
      },
    };
  }

  if (transport === 'log') {
    const dir = path.join(dataDir, 'mail');
    let count = 0;
    return {
      async send(mail) {
        mkdirSync(dir, { recursive: true });
        const safeTo = mail.to.replace(/[^a-z0-9@._-]/gi, '_');
        const file = path.join(dir, `${clock()}-${++count}-${safeTo}.txt`);
        writeFileSync(
          file,
          `From: ${from}\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`,
        );
        log.info(`Mail "${mail.subject}" written to ${file}`);
      },
    };
  }

  /** @type {Promise<{ client: any, SendEmailCommand: any }> | undefined} */
  let ses;
  return {
    async send(mail) {
      // Loaded on first use, so development and tests never load the AWS SDK.
      ses ??= import('@aws-sdk/client-sesv2').then(({ SESv2Client, SendEmailCommand }) => ({
        client: new SESv2Client({ region: sesRegion }),
        SendEmailCommand,
      }));
      const { client, SendEmailCommand } = await ses;
      await client.send(
        new SendEmailCommand({
          FromEmailAddress: from,
          Destination: { ToAddresses: [mail.to] },
          Content: {
            Simple: {
              Subject: { Data: mail.subject, Charset: 'UTF-8' },
              Body: { Text: { Data: mail.text, Charset: 'UTF-8' } },
            },
          },
        }),
      );
    },
  };
}
