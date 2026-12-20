<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- An event's live results on its club's address, /e/<pathId> (LV-01..20). It loads the event,
     then follows RM's changes as they arrive, and keeps working as the final results page. -->
<script setup>
import { Activity, ArrowLeft, LayoutGrid, Rows3, Search, Wifi, WifiOff } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import ByTheNumbers from '../../components/live/ByTheNumbers.vue';
import ClassBoard from '../../components/live/ClassBoard.vue';
import CombinedList from '../../components/live/CombinedList.vue';
import DriverDialog from '../../components/live/DriverDialog.vue';
import EventAnnouncements from '../../components/live/EventAnnouncements.vue';
import EventPhotos from '../../components/live/EventPhotos.vue';
import LiveBoard from '../../components/live/LiveBoard.vue';
import RunTicker from '../../components/live/RunTicker.vue';
import StandingsList from '../../components/live/StandingsList.vue';
import TopTimes from '../../components/live/TopTimes.vue';
import WatchList from '../../components/live/WatchList.vue';
import { useEventPhotos } from '../../composables/useEventPhotos.js';
import { useLiveEvent } from '../../composables/useLiveEvent.js';
import { useMediaQuery } from '../../composables/useMediaQuery.js';
import { usePushFollows } from '../../composables/usePushFollows.js';
import { useWatchList } from '../../composables/useWatchList.js';
import { runGroupOnCourse } from '../../domain/announcements.js';
import { clubToday } from '../../domain/clubDay.js';
import {
  combinedClassGroups,
  combinedStandings,
  dayLabel,
  hasCombined,
} from '../../domain/combined.js';
import { carPhotoOf, photosOfCar } from '../../domain/photos.js';
import {
  classGroups,
  driverName,
  queue,
  searchDrivers,
  standings,
} from '../../domain/results.js';
import {
  followCards,
  latestFinishes,
  RESULT_VIEWS,
  runSlots,
  runsByDriver,
  viewOf,
} from '../../domain/resultsViews.js';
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
const route = useRoute();
const linkedPhoto = Number(route.query.photo) || null;
/** How the results are laid out: Table, Classes or Live (`?view=`, like RM's Results page). */
const layout = computed(() => viewOf(route.query.view));
const VIEW_ICONS = { table: Rows3, classes: LayoutGrid, live: Activity };
/** A view's link keeps the rest of the address; Table is the plain address. @param {string} key */
const viewTo = (key) => ({ query: { ...route.query, view: key === 'table' ? undefined : key } });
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
/** A day of a multi-day event (L22), with its days by address. */
/** @type {import('vue').ComputedRef<import('../../domain/combined.js').MultiDay | null>} */
const multiDay = computed(() => live.event.value?.multiDay ?? null);
/** Day 2 or later: the combined results (the default) or this day's own. */
/** @type {import('vue').Ref<'combined' | 'day'>} */
const scope = ref('combined');
const combined = computed(() => hasCombined(multiDay.value) && scope.value === 'combined');
const dayNumber = computed(() => multiDay.value?.dayNumber ?? 1);
const groups = computed(() =>
  combined.value
    ? combinedClassGroups(live.participants.value, live.notBack.value)
    : classGroups(live.participants.value),
);
const rows = computed(() => standings(live.participants.value, view.value, group.value));
const allClasses = computed(() =>
  groups.value.map((g) => ({ group: g, rows: standings(live.participants.value, 'class', g) })),
);
const combinedRows = computed(() =>
  combinedStandings(live.participants.value, live.notBack.value, dayNumber.value, view.value, group.value),
);
const allCombinedClasses = computed(() =>
  groups.value.map((g) => ({
    group: g,
    rows: combinedStandings(live.participants.value, live.notBack.value, dayNumber.value, 'class', g),
  })),
);
const matches = computed(() => searchDrivers(live.participants.value, search.value));
const queued = computed(() => new Set(queue(live.runs.value).map((r) => r.participantId)));
const watched = computed(() =>
  [...watchList.ids.value].map((id) => drivers.value.get(id)).filter((p) => p !== undefined),
);
/** Each driver's finished runs, and how many run columns the table needs. */
const byDriver = computed(() => runsByDriver(live.runs.value));
/** The Table view's run columns, without reruns. */
const columnRuns = computed(() => runsByDriver(live.runs.value, { skipReruns: true }));
const slots = computed(() => runSlots(columnRuns.value));
const runCount = computed(() => live.runs.value.filter((r) => r.status === 'F').length);
const follows = computed(() => followCards(watched.value, live.participants.value, byDriver.value));
const finishes = computed(() => latestFinishes(live.runs.value, drivers.value, byDriver.value, 10));
/** The top time of the day, for the Classes view's big card. */
const ttod = computed(() => {
  const entry = live.stats.value?.ttod;
  const driver = entry?.participantId != null ? drivers.value.get(Number(entry.participantId)) : null;
  return driver && entry?.ms ? { driver, ms: entry.ms } : null;
});
/** The event's counts, when the club shares them (L37). */
const numbers = computed(() => live.stats.value?.numbers ?? null);
/** Whether the side column has anything: watched drivers, a top time or the counts. */
const hasSide = computed(
  () =>
    watched.value.length > 0 ||
    numbers.value !== null ||
    Object.values(live.stats.value ?? {}).some(
      (e) => e?.participantId != null && drivers.value.has(Number(e.participantId)),
    ),
);
/** On a wide screen with something for it, the side column sits beside the standings. */
const side = computed(() => wide.value && hasSide.value && layout.value !== 'live');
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
/** The event is today's, by the club's clock: announcements and the group on course are news. */
const today = computed(
  () => live.event.value?.date === clubToday(site.club?.timeZone, new Date(now.value)),
);
const onCourse = computed(() => {
  const group = today.value ? runGroupOnCourse(live.event.value) : null;
  return group ? (runGroups.value.get(group.id) ?? null) : null;
});
const updated = computed(() => {
  if (!live.updatedAt.value) return '';
  const minutes = Math.floor((now.value - live.updatedAt.value) / 60_000);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  return `Updated ${new Date(live.updatedAt.value).toLocaleString()}`;
});

/** The same, short enough to share a phone's line with the views: "2 min ago". */
const updatedShort = computed(() => {
  if (!live.updatedAt.value) return '';
  const minutes = Math.floor((now.value - live.updatedAt.value) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return new Date(live.updatedAt.value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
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
  const target = combined.value ? `combined-d${dayNumber.value}-${id}` : `driver-${id}`;
  requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: 'center' }));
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
      <!-- One line on a laptop: back, the event's name, the three views, the run count and when it
           updated. On a phone, two: back and name, then views and status. -->
      <header class="live-header">
        <div class="live-title">
          <RouterLink class="back" to="/" :aria-label="`${site.club?.name ?? 'Club'} events`">
            <ArrowLeft :size="18" aria-hidden="true" />
          </RouterLink>
          <h1>{{ title }}</h1>
          <span v-if="subtitle" class="muted live-subtitle">{{ subtitle }}</span>
        </div>
        <div class="live-bar">
          <nav class="view-links" aria-label="Results view" data-testid="results-views">
            <RouterLink
              v-for="v in RESULT_VIEWS"
              :key="v.key"
              class="view-link"
              :class="{ 'is-current': layout === v.key }"
              :to="viewTo(v.key)"
              :aria-current="layout === v.key ? 'page' : undefined"
              replace
            >
              <component :is="VIEW_ICONS[v.key]" :size="16" aria-hidden="true" />
              {{ v.label }}
            </RouterLink>
          </nav>
          <p class="live-status muted" role="status" data-testid="live-status">
            <component
              :is="live.connected.value ? Wifi : WifiOff"
              :size="16"
              aria-hidden="true"
              :class="{ offline: !live.connected.value }"
            />
            <span>
              {{ runCount }} {{ runCount === 1 ? 'run' : 'runs' }} ·
              <span class="status-long">{{ live.connected.value ? updated : 'Reconnecting…' }}</span>
              <span class="status-short">{{ live.connected.value ? updatedShort : 'Reconnecting…' }}</span>
            </span>
          </p>
        </div>
      </header>
      <p v-if="onCourse" class="on-course" data-testid="on-course">
        <span class="run-group-swatch" :style="{ background: onCourse.color }" aria-hidden="true" />
        {{ onCourse.name }} on course
      </p>

      <nav v-if="multiDay" class="day-links" aria-label="Days of this event" data-testid="day-links">
        <span class="day-links-title">
          <strong>{{ multiDay.name }}</strong>
          <span class="muted">{{ dayLabel(multiDay) }}</span>
        </span>
        <span class="day-links-days">
          <template v-for="d in multiDay.days" :key="d.dayNumber">
            <span v-if="d.dayNumber === multiDay.dayNumber" class="day-link is-current" aria-current="page">
              Day {{ d.dayNumber }}<span class="muted"> · {{ d.name || d.date }}</span>
            </span>
            <RouterLink v-else-if="d.pathId" class="day-link" :to="`/e/${d.pathId}`">
              Day {{ d.dayNumber }}<span class="muted"> · {{ d.name || d.date }}</span>
            </RouterLink>
            <span v-else class="day-link muted" title="Not on live results">
              Day {{ d.dayNumber }} · {{ d.name || d.date }}
            </span>
          </template>
        </span>
      </nav>

      <EventAnnouncements
        v-if="today"
        :items="live.event.value?.announcements ?? []"
        :run-groups="runGroups"
        :now="now"
        :storage-key="`${site.club?.slug ?? ''}:${pathId}`"
      />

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
                  <span class="car-number">#{{ p.carNumber }}</span> {{ driverName(p) }} <span class="muted">{{ p.className }}</span>
                  <span v-if="groupOf(p)" class="run-group">
                    <span class="run-group-swatch" :style="{ background: groupOf(p)?.color }" aria-hidden="true" />
                    {{ groupOf(p)?.label || groupOf(p)?.name }}
                  </span>
                </button>
              </li>
            </ul>
          </div>

          <WatchList v-if="!side && layout === 'table'" :drivers="watched" :queued="queued" @select="open" />

          <!-- Live wraps the standings in its board (following, latest finishes, top times beside);
               Table and Classes show them as they are. -->
          <component
            :is="layout === 'live' ? LiveBoard : 'div'"
            v-bind="layout === 'live' ? { follows, finishes } : { class: 'stack' }"
            @select="open"
            @unwatch="watchList.toggle"
          >

          <div v-if="hasCombined(multiDay)" class="scope-tabs" role="tablist" aria-label="Results of">
            <button
              class="btn"
              :class="{ 'btn-primary': scope === 'combined' }"
              type="button"
              role="tab"
              :aria-selected="scope === 'combined'"
              data-testid="combined-tab"
              @click="scope = 'combined'"
            >
              Combined
            </button>
            <button
              class="btn"
              :class="{ 'btn-primary': scope === 'day' }"
              type="button"
              role="tab"
              :aria-selected="scope === 'day'"
              @click="scope = 'day'"
            >
              Day {{ multiDay?.dayNumber }} only
            </button>
          </div>

          <ClassBoard
            v-if="layout === 'classes' && !combined"
            :participants="live.participants.value"
            :groups="groups"
            :watched="watchList.ids.value"
            :top="ttod?.driver ?? null"
            :top-ms="ttod?.ms ?? 0"
            @select="open"
          />
          <template v-else>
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

          <template v-if="combined">
            <p class="muted combined-note">
              Each driver's best of every day, added up.
              <template v-if="multiDay?.missingDay === 'unranked'">Drivers without a time on every day have no combined place.</template>
            </p>
            <template v-if="view === 'class' && group === 'ALL'">
              <section v-for="c in allCombinedClasses" :key="c.group" class="stack" :aria-label="`Class ${c.group}`">
                <h2>{{ c.group }}</h2>
                <CombinedList :rows="c.rows" view="class" :days="dayNumber" :watched="watchList.ids.value" @select="open" />
              </section>
            </template>
            <CombinedList v-else :rows="combinedRows" :view="view" :days="dayNumber" :watched="watchList.ids.value" @select="open" />
          </template>
          <template v-else-if="view === 'class' && group === 'ALL'">
            <section v-for="c in allClasses" :key="c.group" class="stack" :aria-label="`Class ${c.group}`">
              <h2>{{ c.group }}</h2>
              <StandingsList
                :rows="c.rows"
                :watched="watchList.ids.value"
                :by-driver="layout === 'table' ? columnRuns : null"
                :slots="layout === 'table' ? slots : 0"
                @select="open"
              />
            </section>
          </template>
          <StandingsList
            v-else-if="!combined"
            :rows="rows"
            :watched="watchList.ids.value"
            :by-driver="layout === 'table' ? columnRuns : null"
            :slots="layout === 'table' ? slots : 0"
            @select="open"
          />
          </template>
          <p v-if="!live.participants.value.length && !(combined && live.notBack.value.length)" class="muted">No drivers yet.</p>
            <template #side>
              <TopTimes :stats="live.stats.value" :drivers="drivers" @select="open" />
              <ByTheNumbers :numbers="numbers" />
            </template>
          </component>

          <TopTimes v-if="!side && layout !== 'live'" :stats="live.stats.value" :drivers="drivers" @select="open" />
          <ByTheNumbers v-if="!side && layout !== 'live'" :numbers="numbers" />
        </div>
        <!-- On a laptop or landscape tablet these sit beside the standings. -->
        <aside v-if="side" class="live-side stack" aria-label="Watch list, top times and event numbers">
          <WatchList v-if="layout === 'table'" :drivers="watched" :queued="queued" @select="open" />
          <TopTimes :stats="live.stats.value" :drivers="drivers" @select="open" />
          <ByTheNumbers :numbers="numbers" />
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
.on-course {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-weight: 700;
}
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
  gap: var(--space-2) var(--space-4);
  justify-content: space-between;
  align-items: center;
}
.live-title {
  display: flex;
  gap: var(--space-2);
  align-items: baseline;
  min-width: 0;
  flex: 1 1 20rem;
}
.live-title h1 {
  margin: 0;
  font-size: var(--font-size-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: none;
  max-width: 100%;
}
.live-subtitle {
  font-size: var(--font-size-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.back {
  display: inline-flex;
  align-self: center;
  align-items: center;
  justify-content: center;
  min-width: var(--tap-target);
  min-height: var(--tap-target);
  margin-inline-start: calc(var(--space-3) * -1);
  color: var(--color-text);
}
.live-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  align-items: center;
  justify-content: space-between;
}
.view-links {
  display: flex;
  gap: var(--space-1);
}
.view-link {
  display: inline-flex;
  gap: var(--space-1);
  align-items: center;
  min-height: var(--tap-target);
  padding: 0 var(--space-3);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-pill);
  color: var(--color-text);
  text-decoration: none;
  font-size: var(--font-size-1);
}
.view-link.is-current {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-weight: 700;
}
.live-status {
  display: flex;
  gap: var(--space-1);
  align-items: center;
  margin: 0;
  font-size: var(--font-size-1);
}
.status-short {
  display: none;
}
/* A phone: the views and the status share the second line. */
@media (max-width: 39.99rem) {
  .live-bar {
    width: 100%;
  }
  /* The date and place go under the name instead of beside it. */
  .live-title {
    flex-wrap: wrap;
  }
  .live-subtitle {
    flex-basis: 100%;
    padding-inline-start: calc(var(--tap-target) - var(--space-3) + var(--space-2));
  }
  .live-bar {
    flex-wrap: nowrap;
  }
  /* Room for the status beside the views: the views lose their icons, the status its Wi-Fi
     icon unless it's offline. */
  .view-link {
    padding: 0 var(--space-2);
  }
  .view-link svg,
  .live-status svg:not(.offline) {
    display: none;
  }
  .live-status {
    font-size: var(--font-size-0);
    text-align: end;
  }
  .status-long {
    display: none;
  }
  .status-short {
    display: inline;
  }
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
.scope-tabs,
.view-tabs,
.class-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.day-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  align-items: center;
  padding: var(--space-2) var(--space-3);
  border: var(--border-width) solid var(--color-border-subtle);
  border-radius: var(--radius-2);
  background: var(--color-surface);
}
.day-links-title {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: baseline;
}
.day-links-days {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.day-link {
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-1);
  font-size: var(--font-size-1);
}
.day-link.is-current {
  background: var(--color-surface-2);
  font-weight: 700;
}
.combined-note {
  margin: 0;
  font-size: var(--font-size-1);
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
