// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Where RM Live keeps files: posted results reports now, cloud backups from L6. One interface,
// two places: a folder on disk (development, small installs) and an S3-compatible bucket
// (production: AWS S3 or Cloudflare R2, decided at L10).

/**
 * @typedef {object} Storage
 * @property {(key: string, data: Buffer, options?: { contentType?: string }) => Promise<void>} put
 *   Store a file, replacing any file with the same key.
 * @property {(key: string) => Promise<Buffer | null>} get The file, or null when there is none.
 * @property {(key: string) => Promise<void>} remove Delete a file; no error when there is none.
 */

/** Keys are paths of lowercase names: `reports/12/abc.html.gz`. No `..`, no leading slash. */
const KEY = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*(?:\/[a-z0-9_-]+(?:\.[a-z0-9_-]+)*)*$/i;

/**
 * Throw unless the key is a safe storage key.
 * @param {string} key
 */
export function checkKey(key) {
  if (typeof key !== 'string' || key.length > 300 || !KEY.test(key)) {
    throw new Error(`Invalid storage key: ${JSON.stringify(key)}`);
  }
}

/**
 * Files in a folder. Writes go to a temporary file first, so a crash never leaves half a file.
 * @param {string} root
 * @returns {Storage}
 */
export function diskStorage(root) {
  const file = (/** @type {string} */ key) => {
    checkKey(key);
    return path.join(root, ...key.split('/'));
  };
  return {
    async put(key, data) {
      const target = file(key);
      await mkdir(path.dirname(target), { recursive: true });
      const temp = `${target}.${randomBytes(8).toString('hex')}.tmp`;
      // A new file only this server's user can read (`wx` fails rather than reuse a file).
      await writeFile(temp, data, { flag: 'wx', mode: 0o600 });
      await rename(temp, target);
    },
    async get(key) {
      try {
        return await readFile(file(key));
      } catch (err) {
        if (/** @type {any} */ (err)?.code === 'ENOENT') return null;
        throw err;
      }
    },
    async remove(key) {
      await rm(file(key), { force: true });
    },
  };
}

/**
 * Files in an S3-compatible bucket. Credentials come from `credentials` when given (the
 * bucket's own, such as R2's, which mail through SES can't use), else from the AWS SDK's usual
 * places (environment, shared files or the instance role); never from RM Live's config.
 * @param {{ bucket: string, region: string, endpoint?: string, credentials?: { accessKeyId: string, secretAccessKey: string } }} options
 * @returns {Storage}
 */
export function s3Storage({ bucket, region, endpoint, credentials }) {
  /** @type {Promise<{ client: any, s3: typeof import('@aws-sdk/client-s3') }> | undefined} */
  let loading;
  const load = () => {
    loading ??= import('@aws-sdk/client-s3').then((s3) => ({
      s3,
      client: new s3.S3Client({
        region,
        ...(endpoint ? { endpoint } : {}),
        ...(credentials ? { credentials } : {}),
      }),
    }));
    return loading;
  };
  return {
    async put(key, data, { contentType = 'application/octet-stream' } = {}) {
      checkKey(key);
      const { client, s3 } = await load();
      await client.send(
        new s3.PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ContentType: contentType }),
      );
    },
    async get(key) {
      checkKey(key);
      const { client, s3 } = await load();
      try {
        const out = await client.send(new s3.GetObjectCommand({ Bucket: bucket, Key: key }));
        return Buffer.from(await out.Body.transformToByteArray());
      } catch (err) {
        if (/** @type {any} */ (err)?.name === 'NoSuchKey') return null;
        throw err;
      }
    },
    async remove(key) {
      checkKey(key);
      const { client, s3 } = await load();
      await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

/**
 * The storage the config asks for. The bucket's own credentials, when it has its own (R2), come
 * from `RMLIVE_STORAGE_ACCESS_KEY_ID` and `RMLIVE_STORAGE_SECRET_ACCESS_KEY` in the environment,
 * so the standard AWS variables stay free for SES.
 * @param {Pick<import('../config.js').Config, 'storage' | 'storageBucket' | 'storageRegion' | 'storageEndpoint' | 'dataDir'>} config
 * @param {Record<string, string | undefined>} [env]
 * @returns {Storage}
 */
export function createStorage(config, env = process.env) {
  if (config.storage === 's3') {
    const accessKeyId = env.RMLIVE_STORAGE_ACCESS_KEY_ID;
    const secretAccessKey = env.RMLIVE_STORAGE_SECRET_ACCESS_KEY;
    return s3Storage({
      bucket: config.storageBucket,
      region: config.storageRegion,
      endpoint: config.storageEndpoint || undefined,
      credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
    });
  }
  return diskStorage(path.join(config.dataDir, 'files'));
}

/**
 * Where public photo files go (L18) and the address each is served at. The files are public,
 * so they live apart from everything else: their own bucket (R2, served from photos.axti.me),
 * or `<dataDir>/photos` served by this server under `/photo-files/` (development).
 * @typedef {object} PhotoStorage
 * @property {Storage} files
 * @property {(key: string) => string} url The public address of a stored file, or with `disk`
 *   its path on this server (the platform host).
 * @property {boolean} servedHere Whether this server serves the files (`disk`).
 */

/**
 * The photo storage the config asks for, or null when photos are off (`s3` without a photo
 * bucket and its address).
 * @param {Pick<import('../config.js').Config, 'storage' | 'storageRegion' | 'storageEndpoint' | 'dataDir' | 'photosBucket' | 'photosUrl'>} config
 * @param {Record<string, string | undefined>} [env]
 * @returns {PhotoStorage | null}
 */
export function createPhotoStorage(config, env = process.env) {
  if (config.storage === 's3') {
    if (!config.photosBucket || !config.photosUrl) return null;
    const accessKeyId = env.RMLIVE_STORAGE_ACCESS_KEY_ID;
    const secretAccessKey = env.RMLIVE_STORAGE_SECRET_ACCESS_KEY;
    const base = config.photosUrl;
    return {
      files: s3Storage({
        bucket: config.photosBucket,
        region: config.storageRegion,
        endpoint: config.storageEndpoint || undefined,
        credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
      }),
      url: (key) => `${base}/${key}`,
      servedHere: false,
    };
  }
  return {
    files: diskStorage(path.join(config.dataDir, 'photos')),
    url: (key) => `/photo-files/${key}`,
    servedHere: true,
  };
}
