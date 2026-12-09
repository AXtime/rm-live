// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Today as YYYY-MM-DD in a club's time zone (the device's when it has none or it's unknown), so
 * every page agrees with the platform's "Live today" on which events are today's.
 * @param {string} [timeZone]
 * @param {Date} [now]
 */
export function clubToday(timeZone, now = new Date()) {
  const format = (/** @type {string | undefined} */ zone) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  try {
    return format(timeZone);
  } catch {
    return format(undefined);
  }
}
