<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club home's newest photos (L20): a grid of thumbnails, each opening its event's Photos
     tab at that photo. Nothing shows while the club has no photos. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { getRecentPhotos } from '../api/events.js';

/** @type {import('vue').Ref<import('../api/events.js').RecentPhoto[]>} */
const items = ref([]);

onMounted(async () => {
  try {
    items.value = (await getRecentPhotos(6)).items;
  } catch {
    // Photos are extra: the club's events show without them.
  }
});

const from = computed(() => [...new Set(items.value.map((p) => p.eventName))].slice(0, 2).join(' and '));
</script>

<template>
  <section v-if="items.length" class="recent-photos card" aria-labelledby="recent-photos-h" data-testid="recent-photos">
    <h2 id="recent-photos-h">Recent photos</h2>
    <ul class="photo-grid">
      <li v-for="p in items" :key="`${p.pathId}:${p.id}`">
        <RouterLink
          :to="{ path: `/e/${p.pathId}`, query: { photo: p.id } }"
          :aria-label="p.caption ? `${p.caption}, ${p.eventName}` : `Photo from ${p.eventName}`"
        >
          <img :src="p.thumbUrl" alt="" loading="lazy" decoding="async" />
        </RouterLink>
      </li>
    </ul>
    <p class="muted">From {{ from }}</p>
  </section>
</template>

<style scoped>
.recent-photos {
  display: grid;
  gap: var(--space-3);
  border-radius: var(--radius-3);
}
h2 {
  margin: 0;
  font-size: var(--font-size-3);
}
.photo-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
  list-style: none;
  margin: 0;
  padding: 0;
}
.photo-grid a {
  display: block;
}
.photo-grid img {
  display: block;
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
  border-radius: var(--radius-1);
  background: var(--color-surface-2);
}
p {
  margin: 0;
  font-size: var(--font-size-1);
}
</style>
