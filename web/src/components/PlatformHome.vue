<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- live.axti.me's home: today's live events in every club, recently posted results and the
     clubs on RM Live (PB-01, PB-02, PB-03). Each links to its club's own address. -->
<script setup>
import { onMounted, ref } from 'vue';
import { clubDirectory, recentResults, todayEvents } from '../api/live.js';

/** @type {import('vue').Ref<import('../api/live.js').TodayEvent[]>} */
const today = ref([]);
/** @type {import('vue').Ref<import('../api/live.js').PostedReport[]>} */
const reports = ref([]);
/** @type {import('vue').Ref<import('../api/live.js').ClubListing[]>} */
const clubs = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    const [t, r, c] = await Promise.all([
      todayEvents(),
      recentResults({ recent: true }),
      clubDirectory(),
    ]);
    today.value = t.events;
    reports.value = r.reports;
    clubs.value = c.clubs;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

/** @param {{ name: string, seasonName: string, eventNumber: number }} e */
const label = (e) =>
  e.name || [e.seasonName, e.eventNumber ? `#${e.eventNumber}` : ''].filter(Boolean).join(' ');
</script>

<template>
  <div class="stack" data-testid="platform-home">
    <p v-if="status === 'loading'" class="muted">Loading…</p>
    <p v-else-if="status === 'error'" class="alert" role="alert">
      RM Live can't load its lists right now. Try again in a moment.
    </p>
    <template v-else>
      <section class="stack" aria-labelledby="today-h">
        <h2 id="today-h">Live today</h2>
        <p v-if="!today.length" class="muted">No club is publishing live results today.</p>
        <ul class="tiles">
          <li v-for="e in today" :key="e.url">
            <a class="card tile" :href="e.url">
              <strong>{{ label(e) }}</strong>
              <span class="muted">{{ e.club.name }}<template v-if="e.locationName"> · {{ e.locationName }}</template></span>
            </a>
          </li>
        </ul>
      </section>

      <section class="stack" aria-labelledby="recent-h">
        <h2 id="recent-h">Recent results</h2>
        <p v-if="!reports.length" class="muted">No results were posted in the last week.</p>
        <ul class="tiles">
          <li v-for="r in reports" :key="r.url">
            <a class="card tile" :href="r.url">
              <strong>{{ r.name || `${r.season} #${r.eventNumber}` }}</strong>
              <span class="muted">{{ r.club.name }}<template v-if="r.eventDate"> · {{ r.eventDate }}</template></span>
            </a>
          </li>
        </ul>
        <p><RouterLink to="/results">All recent results</RouterLink></p>
      </section>

      <section class="stack" aria-labelledby="clubs-h">
        <h2 id="clubs-h">Clubs</h2>
        <ul class="club-list">
          <li v-for="c in clubs" :key="c.slug">
            <a :href="c.url">{{ c.name }}</a>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.tiles,
.club-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}
.club-list {
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
}
.tile {
  display: grid;
  gap: var(--space-1);
  color: var(--color-text);
  text-decoration: none;
}
</style>
