// SPDX-License-Identifier: AGPL-3.0-only
import { del, get } from './client.js';

/**
 * @typedef {object} BackupItem
 * @property {string} id
 * @property {string} label
 * @property {'axtbak' | 'rm2'} format `rm2`: an RM 2.3 zip.
 * @property {string} fileName
 * @property {number} createdAt
 * @property {number} size
 * @property {string} sha256
 */

/** The club's cloud backups, newest first. @returns {Promise<{ items: BackupItem[], usage: { count: number, bytes: number } }>} */
export const listBackups = () => get('/club/backups');

/** @param {string} id */
export const deleteBackup = (id) => del(`/club/backups/${encodeURIComponent(id)}`);

/** Where a backup downloads from (the browser sends the login cookie). @param {string} id */
export const backupFileUrl = (id) => `/api/v1/club/backups/${encodeURIComponent(id)}/file`;
