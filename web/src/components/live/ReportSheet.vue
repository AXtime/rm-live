<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A posted RM 2.3 sheet read back into rows (PB-08), shown like live results: Overall, Class
     and PAX, a driver search, a watch list and each driver's runs. The view, class and open driver
     are in the address, so a link opens the same place. -->
<script setup>
import { Search } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useWatchList } from '../../composables/useWatchList.js';
import { classGroups, driverName, searchDrivers, standings } from '../../domain/results.js';
import { useSiteStore } from '../../stores/site.js';
import DriverDialog from './DriverDialog.vue';
import StandingsList from './StandingsList.vue';
import WatchList from './WatchList.vue';

const props = defineProps({
  /** The report's id; the watch list is kept per report. */
  reportId: { type: String, required: true },
  /** @type {import('vue').PropType<import('../../api/reports.js').ReportSheet>} */
  sheet: { type: Object, required: true },
});

const route = useRoute();
const router = useRouter();
const site = useSiteStore();
const participants = computed(() => props.sheet.participants);
const runs = computed(() => props.sheet.runs);
const drivers = computed(() => new Map(participants.value.map((p) => [p.id, p])));
const groups = computed(() => classGroups(participants.value));

// The view, class and open driver live in the address (`?view=class&class=STR&driver=3`), so a
// link opens the same place.
/** @param {unknown} v */
const one = (v) => (Array.isArray(v) ? v[0] : v) ?? '';
/** @type {import('vue').ComputedRef<import('../../domain/results.js').View>} */
const view = computed(() => {
  const v = String(one(route.query.view));
  return v === 'class' || v === 'pax' ? v : 'overall';
});
const group = computed(() => {
  const g = String(one(route.query.class));
  return groups.value.includes(g) ? g : 'ALL';
});
const selected = computed(() => drivers.value.get(Number(one(route.query.driver))) ?? null);

/** The page's own address keys; anything else in the address is dropped. */
const QUERY_KEYS = /** @type {const} */ (['view', 'class', 'driver']);

/** @param {Partial<Record<(typeof QUERY_KEYS)[number], string | undefined>>} changes */
function setQuery(changes) {
  /** @type {Record<string, string>} */
  const query = {};
  for (const key of QUERY_KEYS) {
    const value = key in changes ? changes[key] : String(one(route.query[key]));
    if (value) query[key] = value;
  }
  router.replace({ query });
}

/** @param {'overall' | 'class' | 'pax'} next */
const setView = (next) => setQuery({ view: next === 'overall' ? undefined : next, class: undefined });
/** @param {string} g */
const setGroup = (g) => setQuery({ class: g === 'ALL' ? undefined : g });

const search = ref('');
const matches = computed(() => searchDrivers(participants.value, search.value));
const rows = computed(() => standings(participants.value, view.value, group.value));
const allClasses = computed(() =>
  groups.value.map((g) => ({ group: g, rows: standings(participants.value, 'class', g) })),
);

const watchList = useWatchList(`${site.club?.slug ?? ''}:report:${props.reportId}`);
const watched = computed(() =>
  [...watchList.ids.value].map((i) => drivers.value.get(i)).filter((p) => p !== undefined),
);
const noneQueued = new Set();

/** @param {number} driverId */
function open(driverId) {
  search.value = '';
  setQuery({ driver: String(driverId) });
}

/** @param {number} driverId */
function scrollTo(driverId) {
  /** @type {Parameters<typeof setQuery>[0]} */
  const changes = { driver: undefined };
  if (view.value === 'class') changes.class = undefined;
  // FUN drivers have no PAX place, so they're only in Overall and Class.
  if (view.value === 'pax' && drivers.value.get(driverId)?.isFun) changes.view = undefined;
  setQuery(changes);
  requestAnimationFrame(() =>
    document.getElementById(`driver-${driverId}`)?.scrollIntoView({ block: 'center' }),
  );
}
</script>

<template>
  <div class="stack" data-testid="report-sheet">
    <div class="report-search">
      <label class="visually-hidden" for="report-search">Find a driver</label>
      <Search :size="18" aria-hidden="true" />
      <input
        id="report-search"
        v-model="search"
        type="search"
        placeholder="Find a driver or car number"
        autocomplete="off"
      />
      <ul v-if="matches.length" class="search-results card">
        <li v-for="p in matches" :key="p.id">
          <button class="btn-link" type="button" @click="open(p.id)">
            #{{ p.carNumber }} {{ driverName(p) }} <span class="muted">{{ p.className }}</span>
          </button>
        </li>
      </ul>
    </div>

    <WatchList :drivers="watched" :queued="noneQueued" @select="open" />

    <div class="tabs" role="tablist" aria-label="Standings">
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
    <div v-if="view === 'class'" class="tabs">
      <button
        v-for="g in ['ALL', ...groups]"
        :key="g"
        class="btn"
        :class="{ 'btn-primary': group === g }"
        type="button"
        @click="setGroup(g)"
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
    <p v-if="!participants.length" class="muted">No drivers on this sheet.</p>
    <p class="muted report-note">
      From the sheet {{ sheet.clubName || 'the club' }} posted from AXti.me RM 2. Drivers without a
      time aren't on it.
    </p>

    <DriverDialog
      :driver="selected"
      :runs="runs"
      :watched="selected ? watchList.ids.value.has(selected.id) : false"
      :run-places="false"
      @close="setQuery({ driver: undefined })"
      @toggle-watch="watchList.toggle"
      @scroll-to="scrollTo"
    />
  </div>
</template>

<style scoped>
.report-search {
  position: relative;
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.report-search input {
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
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.report-note {
  font-size: var(--font-size-0);
}
</style>
