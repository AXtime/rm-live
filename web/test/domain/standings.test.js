// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classGroups,
  movement,
  pointsText,
  rulesText,
  searchEntries,
} from '../../src/domain/standings.js';

/** @param {Partial<import('../../src/domain/standings.js').StandingsEntry>} e */
const entry = (e) =>
  /** @type {import('../../src/domain/standings.js').StandingsEntry} */ ({
    name: 'Sam Driver',
    classKey: 'SS',
    rank: 1,
    priorRank: null,
    totalE3: 0,
    totalWithDropsE3: 0,
    eventCount: 0,
    qualified: true,
    points: [],
    dropped: [],
    ...e,
  });

test('points read as RM shows them', () => {
  assert.equal(pointsText(100000), '100');
  assert.equal(pointsText(97500), '97.5');
  assert.equal(pointsText(987654), '987.654');
  assert.equal(pointsText(0), '0');
  assert.equal(pointsText(null), '');
});

test('movement since the event before', () => {
  assert.deepEqual(movement(entry({ rank: 1, priorRank: 3 })), { dir: 'up', by: 2 });
  assert.deepEqual(movement(entry({ rank: 4, priorRank: 3 })), { dir: 'down', by: 1 });
  assert.deepEqual(movement(entry({ rank: 2, priorRank: 2 })), { dir: 'same', by: 0 });
  assert.deepEqual(movement(entry({ rank: 2, priorRank: null })), { dir: 'new', by: 0 });
});

test('the class board splits by class, keeping RM’s order', () => {
  const groups = classGroups([
    entry({ name: 'A', classKey: 'AS' }),
    entry({ name: 'B', classKey: 'AS', rank: 2 }),
    entry({ name: 'C', classKey: 'SS' }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.classKey, g.entries.map((e) => e.name)]),
    [
      ['AS', ['A', 'B']],
      ['SS', ['C']],
    ],
  );
});

test('search by any part of a name', () => {
  const list = [entry({ name: 'Sam Driver' }), entry({ name: 'Pat Racer' })];
  assert.deepEqual(
    searchEntries(list, ' racer ').map((e) => e.name),
    ['Pat Racer'],
  );
  assert.equal(searchEntries(list, '').length, 2);
});

test('the season’s rules in a sentence', () => {
  const s = { classMaxEvents: 8, paxMaxEvents: 0, eventsToQualify: 4 };
  assert.equal(rulesText(s, 'class'), 'Each driver’s best 8 events count. 4 events to qualify.');
  assert.equal(rulesText(s, 'pax'), '4 events to qualify.');
  assert.equal(rulesText({ classMaxEvents: 0, paxMaxEvents: 0, eventsToQualify: 0 }, 'pax'), '');
});
