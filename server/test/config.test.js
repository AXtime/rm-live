// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CONFIG_FILE_NAME, ConfigError, DEFAULTS, loadConfig } from '../src/config.js';
import { tempDir } from './helpers/tmp.js';

test('first run creates the config file with defaults in ./data', (t) => {
  const cwd = tempDir(t);
  const config = loadConfig({ env: {}, cwd });
  assert.deepEqual(config, { ...DEFAULTS, dataDir: path.join(cwd, 'data') });
  const written = JSON.parse(readFileSync(path.join(cwd, 'data', CONFIG_FILE_NAME), 'utf8'));
  assert.deepEqual(written, DEFAULTS);
});

test('the config file overrides defaults and env vars override the file', (t) => {
  const dataDir = tempDir(t);
  writeFileSync(
    path.join(dataDir, CONFIG_FILE_NAME),
    JSON.stringify({ port: 8080, logLevel: 'warn', baseDomain: 'AXti.me', trustProxy: true }),
  );
  const env = { RMLIVE_DATA_DIR: dataDir };
  assert.deepEqual(loadConfig({ env }), {
    port: 8080,
    host: '127.0.0.1',
    logLevel: 'warn',
    baseDomain: 'axti.me',
    trustProxy: true,
    publicScheme: 'http',
    publicPort: 0,
    mailTransport: 'log',
    mailFrom: 'RM Live <no-reply@axti.me>',
    sesRegion: 'us-west-2',
    sourceUrl: 'https://github.com/axtime-old/rm-live',
    dataDir,
  });
  assert.deepEqual(
    loadConfig({
      env: {
        ...env,
        RMLIVE_PORT: '80',
        RMLIVE_HOST: '0.0.0.0',
        RMLIVE_LOG_LEVEL: 'debug',
        RMLIVE_BASE_DOMAIN: 'staging.axti.me',
        RMLIVE_TRUST_PROXY: '0',
        RMLIVE_PUBLIC_SCHEME: 'https',
        RMLIVE_PUBLIC_PORT: '8443',
        RMLIVE_MAIL_TRANSPORT: 'ses',
        RMLIVE_SES_REGION: 'us-east-1',
        RMLIVE_SOURCE_URL: 'https://example.org/fork',
      },
    }),
    {
      port: 80,
      host: '0.0.0.0',
      logLevel: 'debug',
      baseDomain: 'staging.axti.me',
      trustProxy: false,
      publicScheme: 'https',
      publicPort: 8443,
      mailTransport: 'ses',
      mailFrom: 'RM Live <no-reply@axti.me>',
      sesRegion: 'us-east-1',
      sourceUrl: 'https://example.org/fork',
      dataDir,
    },
  );
});

test('invalid settings fail with a readable message naming the setting', (t) => {
  const dataDir = tempDir(t);
  writeFileSync(
    path.join(dataDir, CONFIG_FILE_NAME),
    JSON.stringify({ baseDomain: 'not a domain' }),
  );
  assert.throws(
    () => loadConfig({ env: { RMLIVE_DATA_DIR: dataDir } }),
    (err) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /baseDomain must be a domain name/);
      return true;
    },
  );
  const ok = tempDir(t);
  assert.throws(
    () =>
      loadConfig({
        env: { RMLIVE_DATA_DIR: ok, RMLIVE_PORT: 'eighty', RMLIVE_TRUST_PROXY: 'maybe' },
      }),
    (err) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /RMLIVE_PORT must be a number/);
      assert.match(err.message, /RMLIVE_TRUST_PROXY must be true or false/);
      return true;
    },
  );
});

test('a config file that is not JSON fails with a readable message', (t) => {
  const dataDir = tempDir(t);
  writeFileSync(path.join(dataDir, CONFIG_FILE_NAME), '{ port: ');
  assert.throws(() => loadConfig({ env: { RMLIVE_DATA_DIR: dataDir } }), /is not valid JSON/);
});
