<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- One photo large (L19): caption, credit and cars, with buttons, arrow keys and swipes to the
     next and previous. -->
<script setup>
import { ChevronLeft, ChevronRight, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../api/events.js').EventPhoto[]>} */
  photos: { type: Array, required: true },
  /** The photo shown, by id; null closes the viewer. */
  /** @type {import('vue').PropType<number | null>} */
  openId: { type: Number, default: null },
  /** Car number and class by entry id, for the photo's cars. */
  /** @type {import('vue').PropType<Map<number, { carNumber: string, className: string }>>} */
  cars: { type: Map, required: true },
});
const emit = defineEmits(['update:openId']);

/** @type {import('vue').Ref<HTMLDialogElement | null>} */
const dialog = ref(null);
const index = computed(() => props.photos.findIndex((p) => p.id === props.openId));
const photo = computed(() => props.photos[index.value] ?? null);
const carList = computed(() =>
  (photo.value?.participantIds ?? [])
    .map((id) => props.cars.get(id))
    .filter((c) => c !== undefined)
    .map((c) => `#${c.carNumber} ${c.className}`),
);

watch(
  photo,
  (shown) => {
    if (shown && !dialog.value?.open) dialog.value?.showModal();
    if (!shown && dialog.value?.open) dialog.value.close();
  },
  { flush: 'post' },
);

/** @param {number} step */
function move(step) {
  const next = props.photos[index.value + step];
  if (next) emit('update:openId', next.id);
}

/** @param {KeyboardEvent} e */
function onKey(e) {
  if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'ArrowLeft') move(-1);
}

/** Where a touch started, for swipes. */
let touchX = /** @type {number | null} */ (null);
/** @param {TouchEvent} e */
const onTouchStart = (e) => {
  touchX = e.touches[0]?.clientX ?? null;
};
/** @param {TouchEvent} e */
function onTouchEnd(e) {
  const end = e.changedTouches[0]?.clientX;
  if (touchX === null || end === undefined) return;
  const dx = end - touchX;
  touchX = null;
  if (Math.abs(dx) > 50) move(dx < 0 ? 1 : -1);
}
</script>

<template>
  <dialog
    ref="dialog"
    class="photo-viewer"
    aria-label="Photo"
    data-testid="photo-viewer"
    @close="emit('update:openId', null)"
    @keydown="onKey"
  >
    <template v-if="photo">
      <figure @touchstart.passive="onTouchStart" @touchend="onTouchEnd">
        <img
          :src="photo.url"
          :width="photo.width"
          :height="photo.height"
          :alt="photo.caption || 'Event photo'"
        />
        <figcaption v-if="photo.caption || photo.credit || carList.length" class="stack">
          <span v-if="photo.caption">{{ photo.caption }}</span>
          <span v-if="carList.length" class="muted">{{ carList.join(', ') }}</span>
          <span v-if="photo.credit" class="muted">Photo: {{ photo.credit }}</span>
        </figcaption>
      </figure>
      <div class="viewer-actions">
        <button
          class="btn"
          type="button"
          :disabled="index <= 0"
          aria-label="Previous photo"
          @click="move(-1)"
        >
          <ChevronLeft :size="20" aria-hidden="true" />
        </button>
        <span class="muted">{{ index + 1 }} of {{ photos.length }}</span>
        <button
          class="btn"
          type="button"
          :disabled="index >= photos.length - 1"
          aria-label="Next photo"
          @click="move(1)"
        >
          <ChevronRight :size="20" aria-hidden="true" />
        </button>
        <button class="btn" type="button" aria-label="Close" @click="dialog?.close()">
          <X :size="20" aria-hidden="true" />
        </button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.photo-viewer {
  margin: auto;
  padding: var(--space-3);
  width: min(72rem, 100% - var(--space-4));
  max-height: 96dvh;
  overflow: auto;
  border: 0;
  border-radius: var(--radius-2);
  background: var(--color-surface);
  color: var(--color-text);
}
.photo-viewer::backdrop {
  background: var(--color-backdrop);
}
figure {
  margin: 0;
  display: grid;
  gap: var(--space-2);
}
img {
  display: block;
  width: 100%;
  height: auto;
  max-height: 78dvh;
  object-fit: contain;
}
.viewer-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
</style>
