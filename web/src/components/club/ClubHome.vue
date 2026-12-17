<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A club's home page (club hub design): the masthead, then everything the club has published
     on RM Live. Loads the lists once; ClubHub lays them out around the featured event. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { listEvents } from '../../api/events.js';
import { listReports } from '../../api/reports.js';
import { listSeasons } from '../../api/standings.js';
import { clubToday } from '../../domain/clubDay.js';
import { featuredEvent, seasonOf, seasonsOf } from '../../domain/clubHome.js';
import { useSiteStore } from '../../stores/site.js';
import ClubHub from './ClubHub.vue';
import ClubMasthead from './ClubMasthead.vue';

const site = useSiteStore();
/** @type {import('vue').Ref<import('../../api/events.js').EventSummary[]>} */
const events = ref([]);
/** @type {import('vue').Ref<import('../../api/reports.js').ReportSummary[]>} */
const reports = ref([]);
/** @type {import('vue').Ref<{ year: number, name: string }[]>} */
const seasons = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    // Posted sheets and standings are extra: the page still shows the events without them.
    const [e, r, s] = await Promise.all([
      listEvents(200),
      listReports(200).catch(() => ({ reports: [] })),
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

const today = clubToday(site.club?.timeZone);
const featured = computed(() => featuredEvent(events.value, today));
const latestSeason = computed(() => seasonsOf(events.value)[0] ?? '');
const latestSeasonCount = computed(
  () => events.value.filter((e) => seasonOf(e) === latestSeason.value).length,
);
</script>

<template>
  <div class="club-home" data-testid="club-home">
    <ClubMasthead
      v-if="site.club"
      :club="site.club"
      :season="latestSeason"
      :season-events="latestSeasonCount"
      :has-standings="seasons.length > 0"
      :has-archive="reports.length > 0"
    />
    <div class="club-home-body">
      <p v-if="status === 'loading'" class="muted">Loading events…</p>
      <p v-else-if="status === 'error'" class="alert" role="alert">The events can't be loaded right now.</p>
      <ClubHub
        v-else
        :key="featured ? `${featured.event.pathId}:${featured.live}` : 'none'"
        :events="events"
        :reports="reports"
        :seasons="seasons"
        :featured="featured"
        :today="today"
      />
    </div>
  </div>
</template>

<style scoped>
/* The masthead runs edge to edge: undo the layout's padding around the page. */
.club-home {
  margin: calc(-1 * var(--space-4));
}
@media (min-width: 48rem) {
  .club-home {
    margin: calc(-1 * var(--space-5)) calc(-1 * var(--space-6));
  }
}
.club-home-body {
  max-width: 75rem;
  margin-inline: auto;
  padding: var(--space-4) var(--space-3) var(--space-6);
}
@media (min-width: 48rem) {
  .club-home-body {
    padding: var(--space-6) var(--space-6) var(--space-7);
  }
}
</style>
