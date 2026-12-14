<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- An event's Photos tab (L19): the photos RM sent, newest first, filtered by car, opening large
     in the viewer. -->
<script setup>
import { computed } from 'vue';
import { carsWithPhotos, photosOfCar } from '../../domain/photos.js';
import PhotoViewer from './PhotoViewer.vue';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../api/events.js').EventPhoto[]>} */
  photos: { type: Array, required: true },
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant[]>} */
  participants: { type: Array, required: true },
  /** The event's address, for reports. */
  pathId: { type: String, required: true },
});
/** The car filter, by entry id ('' for every photo); the driver dialog sets it. */
const car = defineModel('car', { type: [Number, String], default: '' });

const cars = computed(() => carsWithPhotos(props.photos, props.participants));
const byId = computed(
  () =>
    new Map(
      props.participants.map((p) => [p.id, { carNumber: p.carNumber, className: p.className }]),
    ),
);
const shown = computed(() =>
  car.value === '' ? props.photos : photosOfCar(props.photos, Number(car.value)),
);
/** The photo open in the viewer, by id (a link from the club home sets it). */
const openId = defineModel('openId', { type: [Number, null], default: null });
</script>

<template>
  <section class="event-photos stack" data-testid="event-photos">
    <div v-if="cars.length" class="photo-filter">
      <label for="photo-car">Car</label>
      <select id="photo-car" v-model="car">
        <option value="">Every photo</option>
        <option v-for="c in cars" :key="c.id" :value="c.id">#{{ c.carNumber }} {{ c.className }}</option>
      </select>
    </div>
    <p v-if="!shown.length" class="muted">No photos{{ car === '' ? ' yet' : ' of this car' }}.</p>
    <ul class="photo-grid">
      <li v-for="p in shown" :key="p.id">
        <button
          class="photo-tile"
          type="button"
          :aria-label="p.caption ? `Show photo: ${p.caption}` : 'Show photo'"
          @click="openId = p.id"
        >
          <img :src="p.thumbUrl" alt="" loading="lazy" decoding="async" />
        </button>
      </li>
    </ul>
    <PhotoViewer v-model:open-id="openId" :photos="shown" :cars="byId" :path-id="pathId" />
  </section>
</template>

<style scoped>
.photo-filter {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.photo-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
  gap: var(--space-2);
}
.photo-tile {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: var(--radius-1);
  overflow: hidden;
  background: var(--color-surface-2);
  aspect-ratio: 3 / 2;
  cursor: pointer;
}
.photo-tile img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
