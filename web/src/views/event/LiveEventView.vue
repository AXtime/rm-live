<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- An event's live results on its club's address, /e/<pathId> (LV-01..20). It loads the event,
     then follows RM's changes as they arrive, and keeps working as the final results page. -->
<script setup>
import { Search, Wifi, WifiOff } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import DriverDialog from '../../components/live/DriverDialog.vue';
import EventPhotos from '../../components/live/EventPhotos.vue';
import RunTicker from '../../components/live/RunTicker.vue';
import StandingsList from '../../components/live/StandingsList.vue';
import TopTimes from '../../components/live/TopTimes.vue';
import WatchList from '../../components/live/WatchList.vue';
import { useEventPhotos } from '../../composables/useEventPhotos.js';
import { useLiveEvent } from '../../composables/useLiveEvent.js';
import { useMediaQuery } from '../../composables/useMediaQuery.js';
import { usePushFollows } from '../../composables/usePushFollows.js';
import { useWatchList } from '../../composables/useWatchList.js';
import { carPhotoOf, photosOfCar } from '../../domain/photos.js';
import {
  classGroups,
  driverName,
  queue,
  searchDrivers,
  standings,
} from '../../domain/results.js';
import { useSiteStore } from '../../stores/site.js';

const props = defineProps({
  /** The event's address. The route keys this view by it, so another event gets a fresh view. */
  pathId: { type: String, required: true },
});
const site = useSiteStore();
const pathId = props.pathId;
const live = useLiveEvent(pathId);
const photos = useEventPhotos(pathId, live.photosVersion);
/** Results or Photos (L19); the Photos tab shows once the event has photos. */
/** @type {import('vue').Ref<'results' | 'photos'>} */
const page = ref('results');
/** The Photos tab's car filter (an entry id, or '' for every photo). */
/** @type {import('vue').Ref<number | ''>} */
const photoCar = ref('');
/** The photo open large, by id. */
/** @type {import('vue').Ref<number | null>} */
const photoOpen = ref(null);
// A link from the club home's photos (`?photo=<id>`, L20) opens that photo once the list is in.
const linkedPhoto = Number(useRoute().query.photo) || null;
if (linkedPhoto) {
  const stop = watch(
    () => photos.items.value,
    (items) => {
      if (!items.some((p) => p.id === linkedPhoto)) return;
      page.value = 'photos';
      photoOpen.value = linkedPhoto;
      queueMicrotask(() => stop());
    },
    { immediate: true },
  );
}
// The Photos tab goes away when the event has no photos left: back to the results, so it never
// comes back on its own later.
watch(
  () => photos.items.value.length,
  (count) => {
    if (count) return;
    page.value = 'results';
    photoCar.value = '';
    photoOpen.value = null;
  },
);
const watchList = useWatchList(`${site.club?.slug ?? ''}:${pathId}`);
const push = usePushFollows(pathId);
/** A laptop or landscape tablet: the watch list and top times go beside the standings. */
const wide = useMediaQuery('(min-width: 64rem)');

/** @type {import('vue').Ref<import('../../domain/results.js').View>} */
const view = ref('overall');
const group = ref('');
const search = ref('');
/** @type {import('vue').Ref<number | null>} */
const selectedId = ref(null);

const drivers = computed(() => new Map(live.participants.value.map((p) => [p.id, p])));
/** Run groups by id; only colours that are a name or a hex value are used. */
const runGroups = computed(
  () =>
    new Map(
      (live.event.value?.runGroups ?? []).map((g) => [
        g.id,
        { ...g, color: /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i.test(g.color) ? g.color : 'transparent' },
      ]),
    ),
);
/** @param {import('../../domain/results.js').Participant} p */
const groupOf = (p) => (p.runGroupId === null ? null : (runGroups.value.get(p.runGroupId) ?? null));
const groups = computed(() => classGroups(live.participants.value));
const rows = computed(() => standings(live.participants.value, view.value, group.value));
const allClasses = computed(() =>
  groups.value.map((g) => ({ group: g, rows: standings(live.participants.value, 'class', g) })),
);
const matches = computed(() => searchDrivers(live.participants.value, search.value));
const queued = computed(() => new Set(queue(live.runs.value).map((r) => r.participantId)));
const watched = computed(() =>
  [...watchList.ids.value].map((id) => drivers.value.get(id)).filter((p) => p !== undefined),
);
/** Whether the side column has anything: watched drivers or a top time. */
const hasSide = computed(
  () =>
    watched.value.length > 0 ||
    Object.values(live.stats.value ?? {}).some(
      (e) => e?.participantId != null && drivers.value.has(Number(e.participantId)),
    ),
);
/** On a wide screen with something for it, the side column sits beside the standings. */
const side = computed(() => wide.value && hasSide.value);
const selected = computed(() =>
  selectedId.value === null ? null : (drivers.value.get(selectedId.value) ?? null),
);

const title = computed(() => {
  const e = live.event.value;
  if (!e) return 'Live results';
  const number = e.eventNumber ? `#${e.eventNumber}` : '';
  return e.name || [e.seasonName, number].filter(Boolean).join(' ') || 'Live results';
});
const subtitle = computed(() => {
  const e = live.event.value;
  if (!e) return '';
  return [e.seasonName && e.eventNumber ? `${e.seasonName} #${e.eventNumber}` : '', e.locationName, e.date]
    .filter(Boolean)
    .join(' · ');
});
watch(title, (t) => {
  document.title = `${t} · ${site.club?.name ?? 'RM Live'}`;
});

// "Updated 2 minutes ago", kept ticking.
const now = ref(Date.now());
const tick = setInterval(() => {
  now.value = Date.now();
}, 10_000);
onBeforeUnmount(() => clearInterval(tick));
const updated = computed(() => {
  if (!live.updatedAt.value) return '';
  const minutes = Math.floor((now.value - live.updatedAt.value) / 60_000);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  return `Updated ${new Date(live.updatedAt.value).toLocaleString()}`;
});

/** @param {'overall' | 'class' | 'pax'} next */
function setView(next) {
  view.value = next;
  if (next === 'class' && !group.value) group.value = 'ALL';
}

/** @param {number} id */
function open(id) {
  selectedId.value = id;
  search.value = '';
}

/** "Photos of this car" in the driver dialog. @param {number} id */
function showPhotos(id) {
  selectedId.value = null;
  photoCar.value = id;
  page.value = 'photos';
}

/** @param {number} id */
function scrollTo(id) {
  page.value = 'results';
  selectedId.value = null;
  if (view.value === 'class' && group.value !== 'ALL') group.value = 'ALL';
  // FUN drivers have no PAX place, so they're only in Overall and Class.
  if (view.value === 'pax' && drivers.value.get(id)?.isFun) view.value = 'overall';
  requestAnimationFrame(() => document.getElementById(`driver-${id}`)?.scrollIntoView({ block: 'center' }));
}
</script>

<template>
  <section class="live stack" data-testid="live-event">
    <p v-if="live.status.value === 'loading'" class="muted">Loading results…</p>
    <template v-else-if="live.status.value === 'not-found'">
      <h1>No such event</h1>
      <p>This event isn't on {{ site.club?.name ?? 'this club' }}'s live results.</p>
      <p><RouterLink to="/">See the club's events</RouterLink></p>
    </template>
    <template v-else-if="live.status.value === 'error'">
      <h1>Live results</h1>
      <p class="alert" role="alert">The results can't be loaded right now.</p>
      <p><button class="btn" type="button" @click="live.reload()">Try again</button></p>
    </template>
    <template v-else>
      <header class="live-header">
        <div>
          <h1>{{ title }}</h1>
          <p class="muted">{{ subtitle }}</p>
        </div>
        <p class="live-status muted" role="status">
          <component
            :is="live.connected.value ? Wifi : WifiOff"
            :size="18"
            aria-hidden="true"
            :class="{ offline: !live.connected.value }"
          />
          <span>{{ live.connected.value ? updated : 'Reconnecting…' }}</span>
        </p>
      </header>

      <RunTicker :runs="live.runs.value" :drivers="drivers" @select="open" />

      <div v-if="photos.items.value.length" class="page-tabs" role="tablist" aria-label="Show">
        <button
          class="btn"
          :class="{ 'btn-primary': page === 'results' }"
          type="button"
          role="tab"
          :aria-selected="page === 'results'"
          @click="page = 'results'"
        >
          Results
        </button>
        <button
          class="btn"
          :class="{ 'btn-primary': page === 'photos' }"
          type="button"
          role="tab"
          :aria-selected="page === 'photos'"
          data-testid="photos-tab"
          @click="page = 'photos'"
        >
          Photos ({{ photos.items.value.length }})
        </button>
      </div>

      <EventPhotos
        v-if="page === 'photos' && photos.items.value.length"
        v-model:car="photoCar"
        v-model:open-id="photoOpen"
        :photos="photos.items.value"
        :participants="live.participants.value"
        :path-id="pathId"
      />

      <div v-else class="live-body" :class="{ 'with-side': side }">
        <div class="live-main stack">

          <div class="live-search">
            <label class="visually-hidden" for="driver-search">Find a driver</label>
            <Search :size="18" aria-hidden="true" />
            <input
              id="driver-search"
              v-model="search"
              type="search"
              placeholder="Find a driver or car number"
              autocomplete="off"
            />
            <ul v-if="matches.length" class="search-results card">
              <li v-for="p in matches" :key="p.id">
                <button class="btn-link" type="button" @click="open(p.id)">
                  #{{ p.carNumber }} {{ driverName(p) }} <span class="muted">{{ p.className }}</span>
                  <span v-if="groupOf(p)" class="run-group">
                    <span class="run-group-swatch" :style="{ background: groupOf(p)?.color }" aria-hidden="true" />
                    {{ groupOf(p)?.label || groupOf(p)?.name }}
                  </span>
                </button>
              </li>
            </ul>
          </div>

          <WatchList v-if="!side" :drivers="watched" :queued="queued" @select="open" />

          <div class="view-tabs" role="tablist" aria-label="Standings">
            <button
              v-for="v in /** @type {const} */ (['overall', 'class', 'pax'])"
              :key="v"
              class="btn"
              :class="{ 'btn-primary': view === v }"
              type="button"
              role="tab"
              :aria-selected="view === v"
              @click="setView(v)"
            >
              {{ v === 'pax' ? 'PAX' : v === 'class' ? 'Class' : 'Overall' }}
            </button>
          </div>
          <div v-if="view === 'class'" class="class-tabs">
            <button
              v-for="g in ['ALL', ...groups]"
              :key="g"
              class="btn"
              :class="{ 'btn-primary': group === g }"
              type="button"
              @click="group = g"
            >
              {{ g }}
            </button>
          </div>

          <template v-if="view === 'class' && group === 'ALL'">
            <section v-for="c in allClasses" :key="c.group" class="stack" :aria-label="`Class ${c.group}`">
              <h2>{{ c.group }}</h2>
              <StandingsList :rows="c.rows" :watched="watchList.ids.value" @select="open" />
            </section>
          </template>
          <StandingsList v-else :rows="rows" :watched="watchList.ids.value" @select="open" />
          <p v-if="!live.participants.value.length" class="muted">No drivers yet.</p>

          <TopTimes v-if="!side" :stats="live.stats.value" :drivers="drivers" @select="open" />
        </div>
        <!-- On a laptop or landscape tablet these sit beside the standings. -->
        <aside v-if="side" class="live-side stack" aria-label="Watch list and top times">
          <WatchList :drivers="watched" :queued="queued" @select="open" />
          <TopTimes :stats="live.stats.value" :drivers="drivers" @select="open" />
        </aside>
      </div>
    </template>

    <DriverDialog
      :driver="selected"
      :runs="live.runs.value"
      :watched="selected ? watchList.ids.value.has(selected.id) : false"
      :push="push"
      :car-photo="selected ? carPhotoOf(photos.items.value, selected.id) : null"
      :photo-count="selected ? photosOfCar(photos.items.value, selected.id).length : 0"
      @close="selectedId = null"
      @toggle-watch="watchList.toggle"
      @scroll-to="scrollTo"
      @photos="showPhotos"
    />
  </section>
</template>

<style scoped>
.live {
  max-width: 80rem;
  margin-inline: auto;
}
@media (min-width: 64rem) {
  .with-side {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 22rem;
    gap: var(--space-5);
    align-items: start;
  }
  .live-side {
    position: sticky;
    top: var(--space-4);
  }
}
.live-header {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  justify-content: space-between;
  align-items: flex-start;
}
.live-status {
  display: flex;
  gap: var(--space-1);
  align-items: center;
  font-size: var(--font-size-1);
}
.offline {
  color: var(--color-warn);
}
.live-search {
  position: relative;
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.live-search input {
  flex: 1;
}
.search-results {
  position: absolute;
  inset-inline: 0;
  top: 100%;
  z-index: 1;
  list-style: none;
  margin: 0;
  padding: var(--space-2);
}
.page-tabs,
.view-tabs,
.class-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.run-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--color-text-muted);
}
.run-group-swatch {
  width: 0.75em;
  height: 0.75em;
  border-radius: 50%;
  border: var(--border-width) solid var(--color-border);
}
</style>
