// SPDX-License-Identifier: AGPL-3.0-only
import { isAvailableShape } from '../tenant/host.js';

// The duplicate-club check (NR-02). A new club is compared with every existing one by its name,
// its short name and its website. A clear match is refused; a near match waits for the site
// admin.

/**
 * Words that don't tell clubs apart: "The Northwest Region SCCA" is "Northwest". Region and
 * chapter words go too, or every pair of regions would look alike.
 */
const FILLER = new Set([
  'the',
  'of',
  'and',
  'a',
  'club',
  'inc',
  'llc',
  'ltd',
  'region',
  'regional',
  'chapter',
  'section',
  'scca',
]);

/**
 * Names of sanctioning bodies and marques. A slug or short name that is exactly one of these
 * waits for the site admin, so a real region can still have it once approved.
 */
export const NEEDS_APPROVAL = Object.freeze(
  new Set([
    'scca',
    'nasa',
    'bmwcca',
    'bmw',
    'porsche',
    'pca',
    'mazda',
    'miata',
    'corvette',
    'ncm',
    'audi',
    'vw',
    'subaru',
    'ford',
    'mustang',
    'tesla',
    'solo',
    'autocross',
    'axti',
  ]),
);

/**
 * The key a name is compared by: lower-case letters and digits, words in order, filler words
 * and accents dropped.
 * @param {string} name
 * @returns {string}
 */
export function nameKey(name) {
  return words(name)
    .filter((w) => !FILLER.has(w))
    .join(' ');
}

/** @param {string} text */
function words(text) {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * A short name's key: letters and digits only ("N.W.R." = "NWR").
 * @param {string} shortName
 */
export function shortNameKey(shortName) {
  return words(shortName).join('');
}

/**
 * The host of a website, lower-cased and without `www.`, or null when it isn't a web address.
 * @param {string | null | undefined} website
 * @returns {string | null}
 */
export function websiteHost(website) {
  if (!website) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host.includes('.') ? host : null;
  } catch {
    return null;
  }
}

/**
 * Hosts that many clubs share (a club page on a social site), so the same host is no evidence
 * that two clubs are one.
 */
const SHARED_HOSTS = new Set([
  'facebook.com',
  'm.facebook.com',
  'instagram.com',
  'sites.google.com',
  'groups.google.com',
  'motorsportreg.com',
  'msreg.com',
  'scca.com',
  'meetup.com',
  'wixsite.com',
  'weebly.com',
  'blogspot.com',
  'wordpress.com',
  'linktr.ee',
]);

/**
 * Edit distance between two strings, stopping early once it passes `max`.
 * @param {string} a
 * @param {string} b
 * @param {number} max
 * @returns {number} The distance, or `max + 1` when it is larger than `max`.
 */
export function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * @typedef {object} ClubKeys
 * @property {number} id
 * @property {string} name
 * @property {string} slug
 * @property {string} nameKey
 * @property {string} shortNameKey
 * @property {string | null} websiteHost
 */

/**
 * @typedef {{ kind: 'none' }
 *   | { kind: 'clear', club: ClubKeys, reason: string }
 *   | { kind: 'near', club: ClubKeys | null, reason: string }} MatchResult
 */

/**
 * Compare a new club with the existing ones.
 * - clear: same name, same short name or same website host;
 * - near: names one or two letters apart, the same words in another order, one name containing
 *   the other, or a sanctioning-body name as the slug or short name.
 * @param {{ name: string, shortName: string, website?: string | null, slug: string }} candidate
 * @param {ClubKeys[]} existing
 * @returns {MatchResult}
 */
export function matchClub(candidate, existing) {
  const key = nameKey(candidate.name);
  const shortKey = shortNameKey(candidate.shortName);
  const host = websiteHost(candidate.website);
  for (const club of existing) {
    if (key !== '' && club.nameKey === key) {
      return { kind: 'clear', club, reason: 'same name' };
    }
    if (shortKey !== '' && club.shortNameKey === shortKey) {
      return { kind: 'clear', club, reason: 'same short name' };
    }
    if (host && !SHARED_HOSTS.has(host) && club.websiteHost === host) {
      return { kind: 'clear', club, reason: 'same website' };
    }
  }
  const sorted = key.split(' ').sort().join(' ');
  for (const club of existing) {
    if (club.nameKey === '' || key === '') continue;
    const max = key.length >= 12 ? 2 : key.length >= 5 ? 1 : 0;
    if (max > 0 && editDistance(key, club.nameKey, max) <= max) {
      return { kind: 'near', club, reason: 'similar name' };
    }
    if (club.nameKey.split(' ').sort().join(' ') === sorted) {
      return { kind: 'near', club, reason: 'same words in the name' };
    }
    const shorter = key.length < club.nameKey.length ? key : club.nameKey;
    const longer = shorter === key ? club.nameKey : key;
    if (shorter.length >= 8 && ` ${longer} `.includes(` ${shorter} `)) {
      return { kind: 'near', club, reason: 'one name contains the other' };
    }
  }
  if (NEEDS_APPROVAL.has(candidate.slug) || NEEDS_APPROVAL.has(shortKey)) {
    return { kind: 'near', club: null, reason: 'sanctioning-body or brand name' };
  }
  return { kind: 'none' };
}

/**
 * Slugs to offer for a club, best first: the short name, the initials of the name, the first
 * word, and the name with hyphens. Only slugs of the right shape that aren't reserved.
 * @param {string} name
 * @param {string} [shortName]
 * @returns {string[]}
 */
export function suggestSlugs(name, shortName = '') {
  const all = words(name);
  const meaningful = all.filter((w) => !FILLER.has(w));
  const candidates = [
    shortNameKey(shortName),
    meaningful.map((w) => w[0]).join(''),
    meaningful[0] ?? '',
    meaningful.slice(0, 2).join('-'),
    meaningful.join('-'),
  ];
  /** @type {string[]} */
  const out = [];
  for (const c of candidates) {
    const slug = c.slice(0, 30).replace(/-+$/, '');
    if (isAvailableShape(slug) && !out.includes(slug)) out.push(slug);
  }
  return out;
}
