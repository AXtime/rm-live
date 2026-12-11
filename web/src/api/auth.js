// SPDX-License-Identifier: AGPL-3.0-only
import { get, patch, post } from './client.js';

/**
 * @typedef {{ id: number, email: string, name: string, emailVerified: boolean, isSiteAdmin: boolean }} MeUser
 * @typedef {{ user: MeUser | null }} Me
 */

/** @returns {Promise<Me>} */
export const fetchMe = () => get('/auth/me');
/** @param {{ name: string, email: string, password: string }} body */
export const signup = (body) => post('/auth/signup', body);
/** @param {{ token: string, password: string }} body @returns {Promise<Me>} */
export const verifyEmail = (body) => post('/auth/verify', body);
export const resendVerification = () => post('/auth/verify/resend');
/** @param {{ email: string, password: string }} body @returns {Promise<Me>} */
export const login = (body) => post('/auth/login', body);
export const logout = () => post('/auth/logout');
/** @param {string} email */
export const requestPasswordReset = (email) => post('/auth/password-reset', { email });
/**
 * Ask for the link that takes back an account from the old live.axti.me (L11).
 * @param {string} email
 */
export const requestAccountClaim = (email) => post('/auth/claim-account', { email });
/** @param {{ token: string, password: string }} body @returns {Promise<Me>} */
export const confirmPasswordReset = (body) => post('/auth/password-reset/confirm', body);
/** @param {{ currentPassword: string, newPassword: string }} body @returns {Promise<Me>} */
export const changePassword = (body) => post('/auth/password', body);
/** @param {{ name: string }} body @returns {Promise<Me>} */
export const updateMe = (body) => patch('/auth/me', body);
