// SPDX-License-Identifier: AGPL-3.0-only
import { del, get, post } from './client.js';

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

/**
 * Claim the old site's RM 2.3 backups with the club's old cloud key (Admins). The key also
 * becomes the club's RM 2.3 key.
 * @param {string} key
 * @returns {Promise<{ added: number, keySet: boolean }>}
 */
export const claimOldBackups = (key) => post('/club/backups/claim', { key });

/**
 * @typedef {object} OldBackupGroup
 * @property {string} oldClubId
 * @property {string} clubName
 * @property {boolean} hasKey
 * @property {number} count
 * @property {number} bytes
 * @property {number} firstMadeAt
 * @property {number} lastMadeAt
 */

/** Old backups no club has claimed (site admin). @returns {Promise<{ groups: OldBackupGroup[] }>} */
export const fetchOldBackups = () => get('/admin/old-backups');

/**
 * Give one old club's backups to a club (site admin).
 * @param {string} oldClubId
 * @param {string} slug
 * @returns {Promise<{ added: number }>}
 */
export const assignOldBackups = (oldClubId, slug) =>
  post('/admin/old-backups/assign', { oldClubId, slug });
