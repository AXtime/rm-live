<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club home's newest photos (L20): a strip of thumbnails, each opening its event's Photos
     tab at that photo. Nothing shows while the club has no photos. -->
<script setup>
import { onMounted, ref } from 'vue';
import { getRecentPhotos } from '../api/events.js';

/** @type {import('vue').Ref<import('../api/events.js').RecentPhoto[]>} */
const items = ref([]);

onMounted(async () => {
  try {
    items.value = (await getRecentPhotos(12)).items;
  } catch {
    // Photos are extra: the club's events show without them.
  }
});
</script>

<template>
  <section v-if="items.length" class="stack" aria-labelledby="recent-photos-h" data-testid="recent-photos">
    <h2 id="recent-photos-h">Recent photos</h2>
    <ul class="photo-strip">
      <li v-for="p in items" :key="`${p.pathId}:${p.id}`">
        <RouterLink
          :to="{ path: `/e/${p.pathId}`, query: { photo: p.id } }"
          :aria-label="p.caption ? `${p.caption}, ${p.eventName}` : `Photo from ${p.eventName}`"
        >
          <img :src="p.thumbUrl" alt="" loading="lazy" decoding="async" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.photo-strip {
  display: flex;
  gap: var(--space-2);
  overflow-x: auto;
  list-style: none;
  margin: 0;
  padding: 0 0 var(--space-1);
  scroll-snap-type: x proximity;
}
.photo-strip li {
  flex: 0 0 auto;
  scroll-snap-align: start;
}
.photo-strip img {
  display: block;
  height: 7rem;
  width: auto;
  aspect-ratio: 3 / 2;
  object-fit: cover;
  border-radius: var(--radius-1);
}
</style>
