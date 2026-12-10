// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readBson } from '../../src/oldSite/bson.js';
import { writeBson } from '../helpers/bson.js';

test('reads the documents mongodump writes', () => {
  const when = new Date(Date.UTC(2019, 5, 2, 9));
  const file = writeBson([
    {
      _id: '5a1b2c3d4e5f60718293a4b5',
      name: 'Test Club',
      season: 2019,
      bestTime: 45.123,
      active: true,
      nothing: null,
      when,
      driver: { name: 'Ann Driver', car: { year: 2004 } },
      coneHits: [{ station: 2, cones: 1 }],
    },
    { _id: '5a1b2c3d4e5f60718293a4b6', name: 'Second' },
  ]);
  const docs = [...readBson(file)];
  assert.equal(docs.length, 2);
  assert.deepEqual(docs[0], {
    _id: '5a1b2c3d4e5f60718293a4b5',
    name: 'Test Club',
    season: 2019,
    bestTime: 45.123,
    active: true,
    nothing: null,
    when: when.getTime(),
    driver: { name: 'Ann Driver', car: { year: 2004 } },
    coneHits: [{ station: 2, cones: 1 }],
  });
  assert.equal(docs[1].name, 'Second');
});

test('a damaged or cut-short file is an error, not a guess', () => {
  const file = writeBson([{ name: 'x' }]);
  assert.throws(() => [...readBson(file.subarray(0, file.length - 2))], /Damaged|ends/);
  const odd = Buffer.from(file);
  odd[4] = 0x13; // decimal128: never used by the old site
  assert.throws(() => [...readBson(odd)], /not supported/);
  // A string whose length runs past its document, with the document's last byte still zero.
  const long = writeBson([{ name: 'abc', n: 1 }]);
  long.writeInt32LE(50, 4 + 1 + 5);
  assert.throws(() => [...readBson(long)], /Damaged/);
});
