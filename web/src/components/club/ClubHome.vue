<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A club's home page (club hub design): the masthead, then everything the club has published
     on RM Live. Loads the lists once; ClubHub lays them out around the featured event. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { listEventSeasons, listEvents } from '../../api/events.js';
import { listReportSeasons } from '../../api/reports.js';
import { listSeasons } from '../../api/standings.js';
import { clubToday } from '../../domain/clubDay.js';
import { featuredEvent, seasonsOf } from '../../domain/clubHome.js';
import { useSiteStore } from '../../stores/site.js';
import ClubHub from './ClubHub.vue';
import ClubMasthead from './ClubMasthead.vue';

const site = useSiteStore();
/** The newest events: the featured event comes from these, and the newest seasons' lists. */
/** @type {import('vue').Ref<import('../../api/events.js').EventSummary[]>} */
const events = ref([]);
/** Every season of the club's events, with counts: the season switch reaches each one. */
/** @type {import('vue').Ref<import('../../api/events.js').EventSeason[]>} */
const eventSeasons = ref([]);
/** @type {import('vue').Ref<{ seasons: { season: string, reports: number }[], total: number }>} */
const archive = ref({ seasons: [], total: 0 });
/** @type {import('vue').Ref<{ year: number, name: string }[]>} */
const seasons = ref([]);
const status = ref('loading');

onMounted(async () => {
  try {
    // Posted sheets and standings are extra: the page still shows the events without them.
    const [e, es, a, s] = await Promise.all([
      listEvents(50),
      listEventSeasons().catch(() => null),
      listReportSeasons().catch(() => ({ seasons: [], total: 0 })),
      listSeasons().catch(() => ({ seasons: [] })),
    ]);
    events.value = e.events;
    // Without the full list, the seasons of the newest events still make a switch.
    eventSeasons.value = es ? es.seasons : seasonsOf(e.events);
    archive.value = a;
    seasons.value = s.seasons;
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
});

const today = clubToday(site.club?.timeZone);
const featured = computed(() => featuredEvent(events.value, today));
const latestSeason = computed(() => eventSeasons.value[0]?.season ?? '');
const latestSeasonCount = computed(() => eventSeasons.value[0]?.events ?? 0);
</script>

<template>
  <div class="club-home" data-testid="club-home">
    <ClubMasthead
      v-if="site.club"
      :club="site.club"
      :season="latestSeason"
      :season-events="latestSeasonCount"
      :has-standings="seasons.length > 0"
      :has-archive="archive.total > 0"
    />
    <div class="club-home-body">
      <p v-if="status === 'loading'" class="muted">Loading events…</p>
      <p v-else-if="status === 'error'" class="alert" role="alert">The events can't be loaded right now.</p>
      <ClubHub
        v-else
        :key="featured ? `${featured.event.pathId}:${featured.live}` : 'none'"
        :events="events"
        :event-seasons="eventSeasons"
        :archive="archive"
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
