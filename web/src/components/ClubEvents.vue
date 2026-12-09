<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A club's events, newest first, with today's on top (PB-04, PB-05), and its latest posted
     results sheets. Each event opens its live results, which stay as the final results. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { listEvents } from '../api/events.js';
import { listReports } from '../api/reports.js';
import { useSiteStore } from '../stores/site.js';

/** @type {import('vue').Ref<import('../api/events.js').EventSummary[]>} */
const events = ref([]);
/** @type {import('vue').Ref<import('../api/reports.js').ReportSummary[]>} */
const reports = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    const [e, r] = await Promise.all([listEvents(100), listReports(5)]);
    events.value = e.events;
    reports.value = r.reports;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

/** Today in the club's time zone, as YYYY-MM-DD, as on the platform's "Live today". */
const today = (() => {
  const timeZone = useSiteStore().club?.timeZone;
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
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
      <section v-if="reports.length" class="stack" aria-labelledby="posted">
        <h2 id="posted">Posted results</h2>
        <ul class="event-list">
          <li v-for="r in reports" :key="r.id">
            <RouterLink class="card event-tile" :to="`/results/${r.id}`">
              <strong>{{ r.name || `${r.season} #${r.eventNumber}` }}</strong>
              <span v-if="r.eventDate" class="muted">{{ longDate(r.eventDate) }}</span>
            </RouterLink>
          </li>
        </ul>
        <p><RouterLink to="/results">All posted results</RouterLink></p>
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
