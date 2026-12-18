// SPDX-License-Identifier: AGPL-3.0-only

// What an event announced (A6): which messages are news now, and what this device closed.

/**
 * @typedef {object} Announcement
 * @property {number} id
 * @property {string} text
 * @property {number | null} runGroupId Null for everyone.
 * @property {number} at When it was sent.
 * @property {number} showUntil News until then, in the list after.
 */

/** Messages shown as news at once: more would push the results out of view. */
const MOST_NEWS = 2;

/**
 * One message for good: RM may use an id again after restoring a backup, never with the same time.
 * @param {Announcement} a
 */
export const announcementKey = (a) => `${a.id}:${a.at}`;

/**
 * Splits an event's messages into the ones to show as news and the rest for the list.
 * @param {readonly Announcement[]} items Newest first.
 * @param {number} now
 * @param {ReadonlySet<string>} closed Keys closed on this device.
 * @returns {{ news: Announcement[], earlier: Announcement[] }}
 */
export function splitAnnouncements(items, now, closed) {
  const news = items
    .filter((a) => a.showUntil > now && !closed.has(announcementKey(a)))
    .slice(0, MOST_NEWS);
  return { news, earlier: items.filter((a) => !news.includes(a)) };
}

/**
 * The run group on course now, or null when RM named none or the group is gone.
 * @param {Record<string, any> | null} event
 * @returns {{ id: number, name: string, color: string, label: string } | null}
 */
export function runGroupOnCourse(event) {
  if (event?.currentRunGroupId == null) return null;
  return (
    event.runGroups?.find((/** @type {{ id: number }} */ g) => g.id === event.currentRunGroupId) ??
    null
  );
}
