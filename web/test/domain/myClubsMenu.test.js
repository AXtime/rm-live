// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handoffLanding, myClubsMenu } from '../../src/domain/myClubsMenu.js';

/**
 * @param {Partial<import('../../src/api/clubs.js').MyClub>} over
 * @returns {import('../../src/api/clubs.js').MyClub}
 */
const aClub = (over) => ({
  id: 1,
  slug: 'alpha',
  name: 'Alpha Autocross',
  status: 'active',
  unclaimed: false,
  role: 'member',
  url: 'https://alpha.axti.me/',
  ...over,
});

const CLAIM = 'https://live.axti.me/claim';

test('active clubs link to their own sites, with the role, for any role', () => {
  const entries = myClubsMenu({
    clubs: [
      aClub({ id: 1, slug: 'alpha', name: 'Alpha', role: 'admin', url: 'https://alpha.axti.me/' }),
      aClub({
        id: 2,
        slug: 'bravo',
        name: 'Bravo',
        role: 'manager',
        url: 'https://bravo.axti.me/',
      }),
      aClub({
        id: 3,
        slug: 'charlie',
        name: 'Charlie',
        role: 'member',
        url: 'https://charlie.axti.me/',
      }),
    ],
    currentSlug: null,
    claimHref: CLAIM,
  });
  assert.deepEqual(
    entries.map((e) => [e.slug, e.kind, e.note, e.href, e.current]),
    [
      ['alpha', 'site', 'Admin', 'https://alpha.axti.me/', false],
      ['bravo', 'site', 'Manager', 'https://bravo.axti.me/', false],
      ['charlie', 'site', 'Member', 'https://charlie.axti.me/', false],
    ],
  );
});

test('the club whose site this is is marked current', () => {
  const [alpha, bravo] = myClubsMenu({
    clubs: [
      aClub({ id: 1, slug: 'alpha', name: 'Alpha' }),
      aClub({ id: 2, slug: 'bravo', name: 'Bravo' }),
    ],
    currentSlug: 'bravo',
    claimHref: CLAIM,
  });
  assert.equal(alpha.current, false);
  assert.equal(bravo.current, true);
});

test('clubs without a site yet lead nowhere; an old Admin is sent to claim theirs', () => {
  const entries = myClubsMenu({
    clubs: [
      aClub({ id: 1, slug: 'old-one', name: 'A old', unclaimed: true, role: 'admin' }),
      aClub({ id: 2, slug: 'old-two', name: 'B old', unclaimed: true, role: 'manager' }),
      aClub({ id: 3, slug: 'new-one', name: 'C new', status: 'pending', role: 'admin' }),
      aClub({ id: 4, slug: 'off', name: 'D off', status: 'suspended', role: 'admin' }),
    ],
    currentSlug: null,
    claimHref: CLAIM,
  });
  assert.deepEqual(
    entries.map((e) => [e.slug, e.kind, e.href]),
    [
      ['old-one', 'claim', `${CLAIM}?slug=old-one`],
      ['old-two', 'pending', null],
      ['new-one', 'pending', null],
      ['off', 'suspended', null],
    ],
  );
  assert.match(entries[2].note, /waiting for approval/);
});

test('rejoin requests already sent show as waiting, sorted in with the clubs', () => {
  const entries = myClubsMenu({
    clubs: [
      aClub({ id: 1, slug: 'alpha', name: 'Alpha' }),
      aClub({ id: 3, slug: 'zulu', name: 'Zulu' }),
    ],
    rejoins: [
      { slug: 'mike', name: 'Mike', role: 'admin', asked: true, url: 'https://mike.axti.me/' },
      { slug: 'nov', name: 'November', role: 'admin', asked: false, url: 'https://nov.axti.me/' },
      // Let in since: listed once, as a club.
      { slug: 'alpha', name: 'Alpha', role: 'admin', asked: true, url: 'https://alpha.axti.me/' },
    ],
    currentSlug: null,
    claimHref: CLAIM,
  });
  assert.deepEqual(
    entries.map((e) => [e.slug, e.kind]),
    [
      ['alpha', 'site'],
      ['mike', 'asked'],
      ['zulu', 'site'],
    ],
  );
  assert.match(entries[1].note, /Asked to rejoin/);
});

test('no clubs, no entries', () => {
  assert.deepEqual(myClubsMenu({ clubs: [], currentSlug: null, claimHref: CLAIM }), []);
});

test('handoffLanding keeps paths on the club’s site and refuses anything else', () => {
  assert.equal(handoffLanding('/'), '/');
  assert.equal(handoffLanding('/events/12'), '/events/12');
  assert.equal(handoffLanding(undefined), '/admin');
  assert.equal(handoffLanding(['/']), '/admin');
  assert.equal(handoffLanding('https://evil.example/'), '/admin');
  assert.equal(handoffLanding('//evil.example/'), '/admin');
  assert.equal(handoffLanding('/\\evil.example/'), '/admin');
  assert.equal(handoffLanding(''), '/admin');
});
