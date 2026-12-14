// SPDX-License-Identifier: AGPL-3.0-only

// Choosing photos for the event page (L19). Pure: no I/O, inputs left as they are.

/** @typedef {import('../api/events.js').EventPhoto} EventPhoto */

/**
 * The photos a car is in (its car photo first), newest first otherwise.
 * @param {readonly EventPhoto[]} photos Newest first, as the server sends them.
 * @param {number} participantId
 * @returns {EventPhoto[]}
 */
export function photosOfCar(photos, participantId) {
  const mine = photos.filter((p) => p.participantIds.includes(participantId));
  return [...mine.filter((p) => p.kind === 'vehicle'), ...mine.filter((p) => p.kind !== 'vehicle')];
}

/**
 * An entry's car photo, if RM sent one.
 * @param {readonly EventPhoto[]} photos
 * @param {number} participantId
 * @returns {EventPhoto | null}
 */
export function carPhotoOf(photos, participantId) {
  return (
    photos.find((p) => p.kind === 'vehicle' && p.participantIds.includes(participantId)) ?? null
  );
}

/**
 * The cars that have photos, for the filter: car number and class, in car number order.
 * @param {readonly EventPhoto[]} photos
 * @param {readonly { id: number, carNumber: string, className: string }[]} participants
 * @returns {{ id: number, carNumber: string, className: string }[]}
 */
export function carsWithPhotos(photos, participants) {
  const ids = new Set(photos.flatMap((p) => p.participantIds));
  return participants
    .filter((p) => ids.has(p.id))
    .map((p) => ({ id: p.id, carNumber: p.carNumber, className: p.className }))
    .sort(
      (a, b) =>
        a.carNumber.localeCompare(b.carNumber, undefined, { numeric: true }) ||
        a.className.localeCompare(b.className),
    );
}
