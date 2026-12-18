// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Pure helpers for the platform home's banner rotator (`components/HeroRotator.vue`).
 */

/** How long a slide stays before the next one slides in, in ms. */
export const SLIDE_MS = 8000;

/** How far a finger must move sideways, in CSS pixels, to count as a swipe. */
export const SWIPE_PX = 40;

/**
 * The slide `delta` steps from `index`, wrapping round both ends.
 * @param {number} index
 * @param {number} delta
 * @param {number} count
 * @returns {number}
 */
export function stepSlide(index, delta, count) {
  if (count < 1) return 0;
  return (((index + delta) % count) + count) % count;
}

/**
 * Which way a touch moved: 1 (swiped left, so the next slide), -1 (swiped right, the one
 * before) or 0 (too short, or more up and down than sideways, so the page is scrolling).
 * @param {number} dx end x minus start x
 * @param {number} dy end y minus start y
 * @returns {-1 | 0 | 1}
 */
export function swipeStep(dx, dy) {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}
