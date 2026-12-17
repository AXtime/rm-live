// SPDX-License-Identifier: AGPL-3.0-only

// The site admin's Overview (L23): what needs doing, and numbers made readable. Pure: no I/O,
// takes the time as an argument, inputs left as they are.

/** @typedef {import('../api/siteAdmin.js').SiteOverview} SiteOverview */

const HOUR = 60 * 60 * 1000;

/** A nightly copy older than this is late: the job runs once a day. */
export const COPY_LATE_MS = 36 * HOUR;

/**
 * @typedef {object} TodoItem
 * @property {string} text
 * @property {string} [to] Where to deal with it.
 * @property {boolean} [urgent] Something is broken, not just waiting.
 */

/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * What needs a site admin, most urgent first.
 * @param {SiteOverview} o
 * @param {number} now Epoch ms.
 * @returns {TodoItem[]}
 */
export function todoItems(o, now) {
  /** @type {TodoItem[]} */
  const items = [];
  const { server, todo, accounts } = o;
  if (accounts.siteAdmins === 0) {
    items.push({
      text: 'No site admin can log in: make one on the server (npm run db -- site-admin)',
      urgent: true,
    });
  } else if (accounts.siteAdmins === 1) {
    items.push({
      text: 'Only one site admin: add another, so one can undo the other’s mistakes',
      to: '/admin/accounts',
    });
  }
  if (server.lastNightly?.problems.length) {
    for (const p of server.lastNightly.problems) items.push({ text: p, urgent: true });
  }
  if (server.nightly) {
    const last = server.lastCopy?.startedAt;
    if (last == null) {
      items.push({ text: 'No nightly database copy has been made yet', urgent: true });
    } else if (now - last > COPY_LATE_MS) {
      items.push({
        text: `The last nightly database copy was ${Math.floor((now - last) / HOUR)} hours ago`,
        urgent: true,
      });
    }
  }
  if (server.mail !== 'ses') {
    items.push({
      text: 'Email is going to the server’s mail folder, not SES: nobody gets mail',
      urgent: true,
    });
  }
  if (todo.approvals) {
    items.push({
      text: `${count(todo.approvals, 'club is', 'clubs are')} waiting for approval`,
      to: '/admin/clubs',
    });
  }
  if (todo.clubsWithoutAdmin.length) {
    items.push({
      text: `No Admin: ${todo.clubsWithoutAdmin.map((c) => c.name).join(', ')}`,
      to: '/admin/clubs',
    });
  }
  if (todo.photoReports) {
    items.push({
      text: `${count(todo.photoReports, 'reported photo is', 'reported photos are')} waiting for clubs to look`,
    });
  }
  if (todo.unclaimedOldBackups) {
    items.push({
      text: `${count(todo.unclaimedOldBackups, 'backup', 'backups')} from the old site not claimed`,
      to: '/admin/storage',
    });
  }
  return [...items.filter((i) => i.urgent), ...items.filter((i) => !i.urgent)];
}

/**
 * @param {number | null} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/**
 * @param {number} sec
 * @returns {string} Like "3 d 4 h" or "12 min".
 */
export function formatUptime(sec) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}
