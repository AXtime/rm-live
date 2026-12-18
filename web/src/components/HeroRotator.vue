<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import { SLIDE_MS, stepSlide, swipeStep } from '../domain/heroRotator.js';

/**
 * A banner that slides to its next slide every few seconds. Each slide is a named slot,
 * `slide-0`, `slide-1` and so on, one per entry of `slides`. It holds still while the pointer is
 * over it, while a keyboard user is inside it, while the tab is hidden, after Pause, and from the
 * start when the reader asked for reduced motion; the dots and the swipe still move it.
 */
const props = defineProps({
  /** One per slide: `label` names it for the dots, like "Claim your old club". */
  slides: { type: Array, required: true },
  /** Names the whole banner for screen readers. */
  label: { type: String, default: 'Highlights' },
});

const reducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const index = ref(0);
/** The reader's choice: false after Pause, and from the start with reduced motion. */
const playing = ref(!reducedMotion);
const hovered = ref(false);
const keyboardInside = ref(false);
const pageHidden = ref(false);
const count = computed(() => props.slides.length);
const moving = computed(
  () =>
    playing.value && !hovered.value && !keyboardInside.value && !pageHidden.value && count.value > 1,
);

/** @param {number} i */
function show(i) {
  index.value = stepSlide(i, 0, count.value);
}
/** @param {number} delta */
function step(delta) {
  index.value = stepSlide(index.value, delta, count.value);
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;
// Reading `index` here restarts the wait whenever the slide changes, by the timer or by hand.
watchEffect((onCleanup) => {
  const shown = index.value;
  if (!moving.value) return;
  timer = setTimeout(() => {
    if (index.value === shown) step(1);
  }, SLIDE_MS);
  onCleanup(() => clearTimeout(timer));
});

function onVisibility() {
  pageHidden.value = document.visibilityState === 'hidden';
}
onMounted(() => {
  onVisibility();
  document.addEventListener('visibilitychange', onVisibility);
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility);
  clearTimeout(timer);
});

/**
 * Only a mouse over the banner holds it. A tap on a phone sends pointerenter with no leave until
 * the next tap elsewhere, which would stop it for good.
 * @param {PointerEvent} e
 * @param {boolean} over
 */
function onPointer(e, over) {
  if (e.pointerType === 'mouse') hovered.value = over;
}

/** Only keyboard focus holds the banner: a click on a dot shouldn't stop it for good. */
function onFocusIn(/** @type {FocusEvent} */ e) {
  const el = /** @type {Element | null} */ (e.target);
  keyboardInside.value = !!el?.matches?.(':focus-visible');
}
function onFocusOut(/** @type {FocusEvent} */ e) {
  const root = /** @type {Element} */ (e.currentTarget);
  const next = /** @type {Node | null} */ (e.relatedTarget);
  if (!next || !root.contains(next)) keyboardInside.value = false;
}

let touchX = 0;
let touchY = 0;
function onTouchStart(/** @type {TouchEvent} */ e) {
  touchX = e.changedTouches[0].clientX;
  touchY = e.changedTouches[0].clientY;
}
function onTouchEnd(/** @type {TouchEvent} */ e) {
  const delta = swipeStep(
    e.changedTouches[0].clientX - touchX,
    e.changedTouches[0].clientY - touchY,
  );
  if (delta) step(delta);
}
</script>

<template>
  <section
    class="rotator"
    aria-roledescription="carousel"
    :aria-label="label"
    data-testid="hero-rotator"
    :style="{ '--slide-ms': `${SLIDE_MS}ms` }"
    @pointerenter="onPointer($event, true)"
    @pointerleave="onPointer($event, false)"
    @focusin="onFocusIn"
    @focusout="onFocusOut"
  >
    <div class="rotator-view" @touchstart.passive="onTouchStart" @touchend="onTouchEnd">
      <div
        class="rotator-track"
        :style="{ '--slide': index }"
        :aria-live="moving ? 'off' : 'polite'"
      >
        <!-- biome-ignore lint/a11y/useSemanticElements: a carousel slide is a group (WAI-ARIA carousel pattern), not a form fieldset -->
        <div
          v-for="(s, i) in slides"
          :key="i"
          class="rotator-slide"
          role="group"
          aria-roledescription="slide"
          :aria-label="`${i + 1} of ${count}: ${s.label}`"
          :aria-hidden="i === index ? undefined : 'true'"
          :inert="i !== index"
          :data-testid="`hero-slide-${i}`"
        >
          <slot :name="`slide-${i}`" />
        </div>
      </div>
    </div>

    <div v-if="count > 1" class="rotator-controls">
      <button
        type="button"
        class="rotator-play"
        :aria-label="playing ? 'Pause the banner' : 'Play the banner'"
        :title="playing ? 'Pause' : 'Play'"
        @click="playing = !playing"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="playing" d="M8 5v14M16 5v14" />
          <path v-else d="M8 5l11 7-11 7z" />
        </svg>
      </button>
      <button
        v-for="(s, i) in slides"
        :key="i"
        type="button"
        class="rotator-dot"
        :class="{ 'is-current': i === index, 'is-moving': i === index && moving }"
        :aria-label="`Show slide ${i + 1}: ${s.label}`"
        :aria-current="i === index ? 'true' : undefined"
        @click="show(i)"
      >
        <span class="rotator-dot-fill" aria-hidden="true"></span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.rotator {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
/* Room round the slides so focus rings aren't cut off by the clipping. */
.rotator-view {
  overflow: hidden;
  margin: calc(-1 * var(--space-2));
}
.rotator-track {
  display: flex;
  transform: translateX(calc(-100% * var(--slide)));
  transition: transform 0.6s cubic-bezier(0.65, 0, 0.35, 1);
}
.rotator-slide {
  flex: 0 0 100%;
  min-width: 0;
  padding: var(--space-2);
  transition: opacity 0.6s ease;
}
.rotator-slide[aria-hidden='true'] {
  opacity: 0;
}

.rotator-controls {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.rotator-play {
  display: grid;
  place-items: center;
  width: var(--tap-target);
  height: var(--tap-target);
  padding: 0;
  border-radius: 50%;
  background: transparent;
  border: var(--border-width) solid var(--color-border);
  color: var(--color-text-muted);
}
.rotator-play svg {
  width: 1rem;
  height: 1rem;
  fill: currentColor;
  stroke: currentColor;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
/* A dot is a full-size tap target with a small bar drawn in it; the current one is longer and
   fills up while the banner waits to move on. */
.rotator-dot {
  display: grid;
  place-items: center;
  min-width: var(--tap-target);
  height: var(--tap-target);
  padding: 0;
  background: transparent;
  border: 0;
}
.rotator-dot::before {
  content: '';
  grid-area: 1 / 1;
  width: 0.625rem;
  height: 0.625rem;
  border-radius: var(--radius-pill);
  background: var(--color-border);
  transition: width 0.3s ease;
}
.rotator-dot.is-current::before {
  width: 2.25rem;
}
.rotator-dot-fill {
  grid-area: 1 / 1;
  justify-self: center;
  width: 0;
  height: 0.625rem;
  border-radius: var(--radius-pill);
  background: var(--color-accent);
}
.rotator-dot.is-current .rotator-dot-fill {
  width: 2.25rem;
}
.rotator-dot.is-moving .rotator-dot-fill {
  animation: fill var(--slide-ms) linear both;
}
@keyframes fill {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0 0 0 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .rotator-track,
  .rotator-slide,
  .rotator-dot::before {
    transition: none;
  }
  .rotator-dot.is-moving .rotator-dot-fill {
    animation: none;
  }
}
</style>
