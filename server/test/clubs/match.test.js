// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashClubKey, KEY_PREFIX, newClubKey } from '../../src/clubs/keys.js';
import {
  editDistance,
  matchClub,
  nameKey,
  shortNameKey,
  suggestSlugs,
  websiteHost,
} from '../../src/clubs/match.js';

/** @param {string} name @param {string} shortName @param {string | null} [website] */
function existing(name, shortName, website = null, id = 1) {
  return {
    id,
    name,
    slug: shortNameKey(shortName),
    nameKey: nameKey(name),
    shortNameKey: shortNameKey(shortName),
    websiteHost: websiteHost(website),
  };
}

test('name keys ignore case, punctuation, accents and filler words', () => {
  assert.equal(nameKey('The Northwest Region, SCCA'), 'northwest');
  assert.equal(nameKey('Club Autocross de Montréal'), 'autocross de montreal');
  assert.equal(nameKey('Bits & Bytes Inc.'), 'bits bytes');
  assert.equal(shortNameKey('N.W.R.'), 'nwr');
});

test('website hosts drop the scheme and www, and need a dot', () => {
  assert.equal(websiteHost('https://www.Example.org/club'), 'example.org');
  assert.equal(websiteHost('example.org'), 'example.org');
  assert.equal(websiteHost('not a site'), null);
  assert.equal(websiteHost(null), null);
});

test('edit distance stops early past the limit', () => {
  assert.equal(editDistance('kitten', 'sitting', 3), 3);
  assert.equal(editDistance('kitten', 'sitting', 1), 2);
  assert.equal(editDistance('abc', 'abc', 0), 0);
});

test('a clear match is the same name, short name or website', () => {
  const clubs = [existing('Northwest Region SCCA', 'NWR', 'https://nwr.example.org')];
  const base = { slug: 'other', website: null };
  assert.equal(
    matchClub({ ...base, name: 'the northwest region', shortName: 'NW' }, clubs).kind,
    'clear',
  );
  assert.equal(matchClub({ ...base, name: 'Some Club', shortName: 'n.w.r' }, clubs).kind, 'clear');
  const bySite = matchClub(
    { ...base, name: 'Some Club', shortName: 'SC', website: 'nwr.example.org' },
    clubs,
  );
  assert.deepEqual(bySite.kind === 'clear' && bySite.reason, 'same website');
});

test('shared hosts such as a social page are no evidence', () => {
  const clubs = [existing('First Club', 'FC', 'https://facebook.com/first')];
  const result = matchClub(
    { slug: 'sc', name: 'Second Club', shortName: 'SC', website: 'https://facebook.com/second' },
    clubs,
  );
  assert.equal(result.kind, 'none');
});

test('near matches: typos, word order, containment and brand names', () => {
  const clubs = [existing('Southern California Autocross', 'SCAX')];
  const near = (/** @type {string} */ name, slug = 'xyz') =>
    matchClub({ slug, name, shortName: 'Q', website: null }, clubs);
  assert.equal(near('Southern Califronia Autocross').kind, 'near');
  assert.equal(near('Autocross Southern California').kind, 'near');
  assert.equal(near('Greater Southern California Autocross').kind, 'near');
  assert.equal(near('Northern Nevada Autocross').kind, 'none');
  assert.equal(near('Totally Different', 'porsche').kind, 'near');
});

test('different regions with similar names are not near matches', () => {
  const clubs = [existing('Northwest Region', 'NWR')];
  const result = matchClub(
    { slug: 'ner', name: 'Northeast Region', shortName: 'NER', website: null },
    clubs,
  );
  assert.equal(result.kind, 'none');
});

test('slug suggestions are valid, unreserved and distinct', () => {
  assert.deepEqual(suggestSlugs('Northwest Region SCCA', 'NWR'), ['nwr', 'northwest']);
  assert.deepEqual(suggestSlugs('The Bay Area Autocross Club', 'BAAX'), [
    'baax',
    'baa',
    'bay',
    'bay-area',
    'bay-area-autocross',
  ]);
  assert.ok(!suggestSlugs('Admin', '').includes('admin'));
});

test('club keys are random, prefixed and stored as a SHA-256', () => {
  const a = newClubKey();
  const b = newClubKey();
  assert.notEqual(a.key, b.key);
  assert.ok(a.key.startsWith(KEY_PREFIX));
  assert.equal(a.key.length, KEY_PREFIX.length + 43);
  assert.equal(a.hash, hashClubKey(a.key));
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.ok(a.key.startsWith(a.prefix));
  assert.equal(a.prefix.length, 12);
});
