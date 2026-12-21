// SPDX-License-Identifier: AGPL-3.0-only
import { get, patch, post } from './client.js';

/**
 * @typedef {{ id: number, email: string, name: string, emailVerified: boolean, isSiteAdmin: boolean }} MeUser
 * @typedef {{ user: MeUser | null }} Me
 */

/** @returns {Promise<Me>} */
export const fetchMe = () => get('/auth/me');
/**
 * The headers that carry a Turnstile answer (see components/HumanCheck.vue); none without one.
 * @param {string} [humanToken]
 * @returns {{ headers?: Record<string, string> }}
 */
export const humanCheckOptions = (humanToken) =>
  humanToken ? { headers: { 'x-turnstile-token': humanToken } } : {};

/** @param {{ name: string, email: string, password: string }} body @param {string} [humanToken] */
export const signup = (body, humanToken) =>
  post('/auth/signup', body, humanCheckOptions(humanToken));
/** @param {{ token: string, password: string }} body @returns {Promise<Me>} */
export const verifyEmail = (body) => post('/auth/verify', body);
export const resendVerification = () => post('/auth/verify/resend');
/**
 * @param {{ email: string, password: string }} body
 * @param {string} [humanToken]
 * @returns {Promise<Me>}
 */
export const login = (body, humanToken) => post('/auth/login', body, humanCheckOptions(humanToken));
export const logout = () => post('/auth/logout');
/** @param {string} email @param {string} [humanToken] */
export const requestPasswordReset = (email, humanToken) =>
  post('/auth/password-reset', { email }, humanCheckOptions(humanToken));
/**
 * Ask for the link that takes back an account from the old live.axti.me (L11).
 * @param {string} email
 * @param {string} [humanToken]
 */
export const requestAccountClaim = (email, humanToken) =>
  post('/auth/claim-account', { email }, humanCheckOptions(humanToken));
/** @param {{ token: string, password: string }} body @returns {Promise<Me>} */
export const confirmPasswordReset = (body) => post('/auth/password-reset/confirm', body);
/** @param {{ currentPassword: string, newPassword: string }} body @returns {Promise<Me>} */
export const changePassword = (body) => post('/auth/password', body);
/** @param {{ name: string }} body @returns {Promise<Me>} */
export const updateMe = (body) => patch('/auth/me', body);
