<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A club's events, newest first, with today's on top (PB-04, PB-05), and its latest posted
     results sheets. Each event opens its live results, which stay as the final results. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { listEvents } from '../api/events.js';
import { listReports } from '../api/reports.js';
import { listSeasons } from '../api/standings.js';
import { clubToday } from '../domain/clubDay.js';
import { useSiteStore } from '../stores/site.js';

/** @type {import('vue').Ref<import('../api/events.js').EventSummary[]>} */
const events = ref([]);
/** @type {import('vue').Ref<import('../api/reports.js').ReportSummary[]>} */
const reports = ref([]);
/** @type {import('vue').Ref<{ year: number, name: string }[]>} */
const seasons = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    // Standings are extra: the page still shows the events if they can't be read.
    const [e, r, s] = await Promise.all([
      listEvents(100),
      listReports(5),
      listSeasons().catch(() => ({ seasons: [] })),
    ]);
    events.value = e.events;
    reports.value = r.reports;
    seasons.value = s.seasons;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

const today = clubToday(useSiteStore().club?.timeZone);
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
        <ul class="tile-grid">
          <li v-for="e in todays" :key="e.pathId">
            <RouterLink class="card event-tile event-today" :to="`/e/${e.pathId}`">
              <strong>{{ label(e) }}</strong>
              <span class="muted">{{ e.locationName }}</span>
            </RouterLink>
          </li>
        </ul>
      </section>
      <section v-if="seasons.length" class="stack" aria-labelledby="standings">
        <h2 id="standings">Season standings</h2>
        <ul class="tile-grid">
          <li v-for="s in seasons.slice(0, 3)" :key="s.year">
            <RouterLink class="card event-tile" :to="`/standings/${s.year}`">
              <strong>{{ s.name || `${s.year} season` }}</strong>
              <span class="muted">Class, PAX and more, after every event</span>
            </RouterLink>
          </li>
        </ul>
      </section>
      <section v-if="reports.length" class="stack" aria-labelledby="posted">
        <h2 id="posted">Posted results</h2>
        <ul class="tile-grid">
          <li v-for="r in reports" :key="r.id">
            <RouterLink class="card event-tile" :to="`/results/${r.id}`">
              <strong>{{ r.name || `${r.season} #${r.eventNumber}` }}</strong>
              <span v-if="r.eventDate" class="muted">{{ longDate(r.eventDate) }}</span>
            </RouterLink>
          </li>
        </ul>
        <p><RouterLink to="/results">All posted results</RouterLink></p>
      </section>
      <p v-if="!events.length" class="muted">
        No events yet. They appear here when the club publishes them from AXti.me RM.
      </p>
      <section v-if="earlier.length" class="stack" aria-labelledby="events">
        <h2 id="events">Events</h2>
        <ul class="tile-grid">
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
.event-tile {
  display: grid;
  height: 100%;
  gap: var(--space-1);
  color: var(--color-text);
  text-decoration: none;
}
.event-today {
  border-color: var(--color-accent);
}
</style>
