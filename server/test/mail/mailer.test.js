// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createMailer } from '../../src/mail/mailer.js';
import * as templates from '../../src/mail/templates.js';
import { memoryLogger } from '../helpers/log.js';
import { tempDir } from '../helpers/tmp.js';

test('the log transport writes each mail to data/mail and logs where', async (t) => {
  const dataDir = tempDir(t);
  const log = memoryLogger();
  const mailer = createMailer({
    transport: 'log',
    from: 'RM Live <x@axti.me>',
    dataDir,
    log,
    clock: () => 5,
  });
  await mailer.send({ to: 'pat@example.com', subject: 'Hello', text: 'Body' });
  const files = readdirSync(path.join(dataDir, 'mail'));
  assert.deepEqual(files, ['5-1-pat@example.com.txt']);
  assert.equal(
    readFileSync(path.join(dataDir, 'mail', files[0]), 'utf8'),
    'From: RM Live <x@axti.me>\nTo: pat@example.com\nSubject: Hello\n\nBody\n',
  );
  assert.ok(log.lines.some((line) => line.includes('Mail "Hello" written to')));
});

test('the memory transport keeps mails for tests', async () => {
  const mailer = createMailer({ transport: 'memory', from: 'x', dataDir: '', log: memoryLogger() });
  await mailer.send({ to: 'a@b.c', subject: 's', text: 't' });
  assert.deepEqual(mailer.sent, [{ to: 'a@b.c', subject: 's', text: 't' }]);
});

test('templates put the link in the text and say when it expires', () => {
  const verify = templates.verifyEmail({
    name: 'Pat',
    link: 'https://live.axti.me/verify?token=abc',
  });
  assert.match(verify.text, /https:\/\/live\.axti\.me\/verify\?token=abc/);
  assert.match(verify.text, /3 days/);
  const reset = templates.resetPassword({ name: 'Pat', link: 'L' });
  assert.match(reset.text, /1 hour/);
});
