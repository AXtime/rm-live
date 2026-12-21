// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CONFIG_FILE_NAME, ConfigError, DEFAULTS, loadConfig } from '../src/config.js';
import { tempDir } from './helpers/tmp.js';

const KEY = Buffer.alloc(32, 7).toString('base64');

test('first run creates the config file with defaults in ./data', (t) => {
  const cwd = tempDir(t);
  const config = loadConfig({ env: {}, cwd });
  assert.deepEqual(config, {
    ...DEFAULTS,
    dataDir: path.join(cwd, 'data'),
    backupKey: '',
    vapidPublicKey: '',
    vapidPrivateKey: '',
    turnstileSiteKey: '',
    turnstileSecret: '',
  });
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
    dataDir,
    backupKey: '',
    vapidPublicKey: '',
    vapidPrivateKey: '',
    turnstileSiteKey: '',
    turnstileSecret: '',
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
        RMLIVE_PHOTOS_BUCKET: 'axtime-photos',
        RMLIVE_PHOTOS_URL: 'https://photos.axti.me',
        RMLIVE_PHOTO_QUOTA_GB: '20',
        RMLIVE_PHOTO_BACKUP_QUOTA_GB: '200',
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
      contactEmail: '',
      storage: 'disk',
      storageBucket: '',
      storageRegion: 'us-west-2',
      storageEndpoint: '',
      photosBucket: 'axtime-photos',
      photosUrl: 'https://photos.axti.me',
      photoQuotaGb: 20,
      photoBackupQuotaGb: 200,
      dataDir,
      backupKey: '',
      vapidPublicKey: '',
      vapidPrivateKey: '',
      turnstileSiteKey: '',
      turnstileSecret: '',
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

test('a bucket for file storage comes from the environment, and s3 needs one', (t) => {
  const dataDir = tempDir(t);
  const config = loadConfig({
    env: {
      RMLIVE_DATA_DIR: dataDir,
      RMLIVE_STORAGE: 's3',
      RMLIVE_STORAGE_BUCKET: 'rmlive-files',
      RMLIVE_STORAGE_REGION: 'auto',
      RMLIVE_STORAGE_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
      RMLIVE_BACKUP_KEY: KEY,
    },
  });
  assert.equal(config.storage, 's3');
  assert.equal(config.backupKey, KEY);
  const written = JSON.parse(readFileSync(path.join(dataDir, CONFIG_FILE_NAME), 'utf8'));
  assert.equal('backupKey' in written, false, 'the key never goes in the config file');
  assert.equal(config.storageBucket, 'rmlive-files');
  assert.equal(config.storageRegion, 'auto');
  assert.throws(
    () => loadConfig({ env: { RMLIVE_DATA_DIR: tempDir(t), RMLIVE_STORAGE: 's3' } }),
    /storageBucket \(RMLIVE_STORAGE_BUCKET\) must be set/,
  );
  const s3 = { RMLIVE_STORAGE: 's3', RMLIVE_STORAGE_BUCKET: 'rmlive-files' };
  assert.throws(
    () => loadConfig({ env: { RMLIVE_DATA_DIR: tempDir(t), ...s3 } }),
    /RMLIVE_BACKUP_KEY must be set/,
  );
  assert.throws(
    () => loadConfig({ env: { RMLIVE_DATA_DIR: tempDir(t), ...s3, RMLIVE_BACKUP_KEY: 'short' } }),
    /RMLIVE_BACKUP_KEY must be 32 bytes/,
  );
  assert.throws(
    () => loadConfig({ env: { RMLIVE_DATA_DIR: tempDir(t), RMLIVE_STORAGE: 'ftp' } }),
    /RMLIVE_STORAGE must be disk or s3/,
  );
});

test('VAPID keys come from the environment only, both or neither', (t) => {
  const dataDir = tempDir(t);
  const env = {
    RMLIVE_DATA_DIR: dataDir,
    RMLIVE_VAPID_PUBLIC_KEY: 'public',
    RMLIVE_VAPID_PRIVATE_KEY: 'private',
  };
  const config = loadConfig({ env });
  assert.equal(config.vapidPublicKey, 'public');
  assert.equal(config.vapidPrivateKey, 'private');
  const written = JSON.parse(readFileSync(path.join(dataDir, CONFIG_FILE_NAME), 'utf8'));
  assert.equal('vapidPrivateKey' in written, false, 'the key never goes in the config file');
  assert.throws(
    () => loadConfig({ env: { RMLIVE_DATA_DIR: dataDir, RMLIVE_VAPID_PUBLIC_KEY: 'public' } }),
    /Set both RMLIVE_VAPID_PUBLIC_KEY and RMLIVE_VAPID_PRIVATE_KEY, or neither/,
  );
});
