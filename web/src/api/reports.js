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

/**
 * Every season of the club's posted reports with how many each has, latest first, and the total.
 * @returns {Promise<{ seasons: { season: string, reports: number }[], total: number }>}
 */
export const listReportSeasons = () => get('/reports/seasons');

/**
 * One season's posted reports, latest event first.
 * @param {string} season
 * @returns {Promise<{ reports: ReportSummary[] }>}
 */
export const listSeasonReports = (season) => get(`/reports?season=${encodeURIComponent(season)}`);

/** @param {string} id @returns {Promise<{ report: ReportSummary }>} */
export const getReport = (id) => get(`/reports/${encodeURIComponent(id)}`);

/**
 * A posted RM 2.3 sheet read back into rows, in the shapes live results use.
 * @typedef {object} ReportSheet
 * @property {string} clubName
 * @property {string} eventName
 * @property {string} date As the sheet shows it.
 * @property {number} conePenaltyMs
 * @property {import('../domain/results.js').Participant[]} participants
 * @property {(import('../domain/results.js').Run & { best: boolean })[]} runs
 */

/**
 * The report's sheet as rows, or null when it isn't a sheet the server can read.
 * @param {string} id
 * @returns {Promise<{ sheet: ReportSheet | null }>}
 */
export const getReportSheet = (id) => get(`/reports/${encodeURIComponent(id)}/sheet`);

/** Where a report's HTML is served (sandboxed), for a frame. @param {string} id */
export const reportHtmlUrl = (id) => `/api/v1/reports/${encodeURIComponent(id)}/html`;
