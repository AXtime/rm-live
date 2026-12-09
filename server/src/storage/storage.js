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
      await writeFile(temp, data);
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
 * Files in an S3-compatible bucket. Credentials come from the AWS SDK's usual places
 * (environment, shared files or the instance role), never from RM Live's config.
 * @param {{ bucket: string, region: string, endpoint?: string }} options
 * @returns {Storage}
 */
export function s3Storage({ bucket, region, endpoint }) {
  /** @type {Promise<{ client: any, s3: typeof import('@aws-sdk/client-s3') }> | undefined} */
  let loading;
  const load = () => {
    loading ??= import('@aws-sdk/client-s3').then((s3) => ({
      s3,
      client: new s3.S3Client({ region, ...(endpoint ? { endpoint } : {}) }),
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
 * The storage the config asks for.
 * @param {Pick<import('../config.js').Config, 'storage' | 'storageBucket' | 'storageRegion' | 'storageEndpoint' | 'dataDir'>} config
 * @returns {Storage}
 */
export function createStorage(config) {
  if (config.storage === 's3') {
    return s3Storage({
      bucket: config.storageBucket,
      region: config.storageRegion,
      endpoint: config.storageEndpoint || undefined,
    });
  }
  return diskStorage(path.join(config.dataDir, 'files'));
}
