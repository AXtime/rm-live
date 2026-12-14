// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carPhotoOf, carsWithPhotos, photosOfCar } from '../../src/domain/photos.js';

/** @param {number} id @param {'event' | 'vehicle'} kind @param {number[]} participantIds */
const photo = (id, kind, participantIds) => ({
  id,
  kind,
  url: `/d/${id}`,
  thumbUrl: `/t/${id}`,
  width: 2048,
  height: 1365,
  caption: '',
  credit: '',
  takenAt: null,
  participantIds,
});

const photos = [
  photo(9, 'event', [1, 2]),
  photo(8, 'vehicle', [2]),
  photo(7, 'event', [2]),
  photo(6, 'vehicle', [1]),
];

test("a car's photos: its car photo first, then newest first", () => {
  assert.deepEqual(
    photosOfCar(photos, 2).map((p) => p.id),
    [8, 9, 7],
  );
  assert.deepEqual(photosOfCar(photos, 3), []);
  assert.equal(carPhotoOf(photos, 1)?.id, 6);
  assert.equal(carPhotoOf(photos, 3), null);
});

test('the car filter lists cars with photos in number order', () => {
  const entries = [
    { id: 1, carNumber: '10', className: 'SS' },
    { id: 2, carNumber: '9', className: 'STR' },
    { id: 3, carNumber: '1', className: 'SS' },
  ];
  assert.deepEqual(
    carsWithPhotos(photos, entries).map((c) => c.carNumber),
    ['9', '10'],
  );
});
