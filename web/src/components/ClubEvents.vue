<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A club's events, newest first, with today's on top (PB-04, PB-05). Each opens its live
     results, which stay as the final results after the event. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { listEvents } from '../api/events.js';

/** @type {import('vue').Ref<import('../api/events.js').EventSummary[]>} */
const events = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    events.value = (await listEvents(100)).events;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

/** Today on this device, as YYYY-MM-DD. */
const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const todays = computed(() => events.value.filter((e) => e.date === today));
const earlier = computed(() => events.value.filter((e) => e.date !== today));

/** @param {import('../api/events.js').EventSummary} e */
const label = (e) =>
  e.name || [e.seasonName, e.eventNumber ? `#${e.eventNumber}` : ''].filter(Boolean).join(' ');
/** @param {string} date */
const longDate = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
</script>

<template>
  <div class="stack" data-testid="club-events">
    <p v-if="status === 'loading'" class="muted">Loading events…</p>
    <p v-else-if="status === 'error'" class="alert" role="alert">The events can't be loaded right now.</p>
    <template v-else>
      <section v-if="todays.length" class="stack" aria-labelledby="today">
        <h2 id="today">Live today</h2>
        <RouterLink v-for="e in todays" :key="e.pathId" class="card event-tile event-today" :to="`/e/${e.pathId}`">
          <strong>{{ label(e) }}</strong>
          <span class="muted">{{ e.locationName }}</span>
        </RouterLink>
      </section>
      <section class="stack" aria-labelledby="events">
        <h2 id="events">Events</h2>
        <p v-if="!earlier.length" class="muted">
          No events yet. They appear here when the club publishes them from AXti.me RM.
        </p>
        <ul class="event-list">
          <li v-for="e in earlier" :key="e.pathId">
            <RouterLink class="card event-tile" :to="`/e/${e.pathId}`">
              <strong>{{ label(e) }}</strong>
              <span class="muted">{{ longDate(e.date) }}<template v-if="e.locationName"> · {{ e.locationName }}</template></span>
            </RouterLink>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.event-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}
.event-tile {
  display: grid;
  gap: var(--space-1);
  color: var(--color-text);
  text-decoration: none;
}
.event-today {
  border-color: var(--color-accent);
}
</style>
