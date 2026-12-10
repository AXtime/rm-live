// SPDX-License-Identifier: AGPL-3.0-only
import { get } from './client.js';

/**
 * @typedef {{ slug: string, name: string }} ClubRef
 * @typedef {{ club: ClubRef, name: string, seasonName: string, eventNumber: number, locationName: string, date: string, url: string }} TodayEvent
 * @typedef {import('./reports.js').ReportSummary & { club: ClubRef, url: string }} PostedReport
 * @typedef {{ slug: string, name: string, shortName: string, url: string }} ClubListing
 */

/** Events live today in every club. @returns {Promise<{ events: TodayEvent[] }>} */
export const todayEvents = () => get('/live/today');

/**
 * Recently posted reports from every club.
 * @param {{ recent?: boolean }} [options] `recent`: the last 7 days, at most 5.
 * @returns {Promise<{ reports: PostedReport[], total: number }>} `total`: every report in the
 *   same window, without the limit.
 */
export const recentResults = ({ recent = false } = {}) =>
  get(recent ? '/live/results?days=7&limit=5' : '/live/results');

/** @returns {Promise<{ clubs: ClubListing[] }>} */
export const clubDirectory = () => get('/live/clubs');
