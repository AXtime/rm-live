<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The body of a club's home page: the featured event and the season's events on the left, the
     standings, followed drivers, photos and notes on the right. On a phone it is one column,
     most useful first: event, standings, drivers, photos, events, archive. -->
<script setup>
import { computed } from 'vue';
import { useFeaturedEvent } from '../../composables/useFeaturedEvent.js';
import { usePushFollows } from '../../composables/usePushFollows.js';
import { useWatchList } from '../../composables/useWatchList.js';
import { followedDrivers } from '../../domain/clubHome.js';
import { useSiteStore } from '../../stores/site.js';
import RecentPhotos from '../RecentPhotos.vue';
import FeaturedEvent from './FeaturedEvent.vue';
import FollowedDrivers from './FollowedDrivers.vue';
import ResultsArchive from './ResultsArchive.vue';
import SeasonEvents from './SeasonEvents.vue';
import StandingsPeek from './StandingsPeek.vue';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../api/events.js').EventSummary[]>} */
  events: { type: Array, required: true },
  /** @type {import('vue').PropType<import('../../api/events.js').EventSeason[]>} */
  eventSeasons: { type: Array, required: true },
  /** @type {import('vue').PropType<{ seasons: { season: string, reports: number }[], total: number }>} */
  archive: { type: Object, required: true },
  /** @type {import('vue').PropType<{ year: number, name: string }[]>} */
  seasons: { type: Array, required: true },
  /** @type {import('vue').PropType<{ event: import('../../api/events.js').EventSummary, live: boolean, alsoToday: import('../../api/events.js').EventSummary[] } | null>} */
  featured: { type: Object, default: null },
  /** Today in the club's time zone. */
  today: { type: String, default: '' },
});

const site = useSiteStore();
const pathId = props.featured?.event.pathId ?? '';
const live = props.featured?.live ?? false;
const lead = pathId ? useFeaturedEvent(pathId, live) : null;
// The drivers this viewer follows only matter while the event runs.
const watchList = live ? useWatchList(`${site.club?.slug ?? ''}:${pathId}`) : null;
const push = live ? usePushFollows(pathId) : null;
const followed = computed(() =>
  lead && watchList && push
    ? followedDrivers(lead.participants.value, watchList.ids.value, push.cars.value)
    : [],
);
const notified = computed(() => push?.cars.value.size ?? 0);
</script>

<template>
  <div class="hub">
    <div class="hub-col hub-main">
      <FeaturedEvent
        v-if="props.featured && lead"
        class="hub-featured"
        :summary="props.featured.event"
        :live="props.featured.live"
        :also-today="props.featured.alsoToday"
        :status="lead.status.value"
        :event="lead.event.value"
        :participants="lead.participants.value"
        :runs="lead.runs.value"
        :stats="lead.stats.value"
        :updated-at="lead.updatedAt.value"
      />
      <p v-else class="card muted hub-featured">
        No events yet. They appear here when the club publishes them from AXti.me RM.
      </p>
      <SeasonEvents
        v-if="eventSeasons.length"
        class="hub-events"
        :seasons="eventSeasons"
        :events="events"
        :today="today"
      />
      <ResultsArchive
        v-if="archive.total"
        class="hub-archive"
        :seasons="archive.seasons"
        :total="archive.total"
      />
    </div>
    <div class="hub-col hub-side">
      <StandingsPeek v-if="seasons.length" class="hub-standings" :year="seasons[0].year" :name="seasons[0].name" />
      <FollowedDrivers
        v-if="followed.length"
        class="hub-followed"
        :path-id="pathId"
        :drivers="followed"
        :notified="notified"
      />
      <RecentPhotos class="hub-photos" />
      <section class="card hub-about" aria-labelledby="about-h">
        <h2 id="about-h">About these results</h2>
        <p class="muted">
          Times come straight from the club's timing computer running AXti.me RM, a few seconds
          after each run. Final results stay here after the event.
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hub {
  display: grid;
  gap: var(--space-4);
  align-items: start;
}
/* One column: the two columns' cards interleave, most useful first. */
.hub-col {
  display: contents;
}
.hub-featured {
  order: 1;
}
.hub-standings {
  order: 2;
}
.hub-followed {
  order: 3;
}
.hub-photos {
  order: 4;
}
.hub-events {
  order: 5;
}
.hub-archive {
  order: 6;
}
.hub-about {
  order: 7;
}
.hub-about h2 {
  margin: 0 0 var(--space-2);
  font-size: var(--font-size-3);
}
.hub-about p {
  margin: 0;
  font-size: var(--font-size-1);
}
@media (min-width: 64rem) {
  .hub {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    gap: var(--space-5);
  }
  .hub-col {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
  }
}
</style>
