// SPDX-License-Identifier: AGPL-3.0-only
import { get } from './client.js';

/**
 * @typedef {object} ReportSummary
 * @property {string} id
 * @property {string} name
 * @property {string} season
 * @property {number} eventNumber
 * @property {string} eventDate YYYY-MM-DD or ''.
 * @property {number} postedAt
 */

/** This club's posted results reports, newest first. @returns {Promise<{ reports: ReportSummary[] }>} */
export const listReports = (limit = 50) => get(`/reports?limit=${limit}`);

/** @param {string} id @returns {Promise<{ report: ReportSummary }>} */
export const getReport = (id) => get(`/reports/${encodeURIComponent(id)}`);

/** Where a report's HTML is served (sandboxed), for a frame. @param {string} id */
export const reportHtmlUrl = (id) => `/api/v1/reports/${encodeURIComponent(id)}/html`;
