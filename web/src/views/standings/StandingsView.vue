<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /standings and /standings/<year> on a club's address (L15): the season standings RM 3 sent
     (L14). Class, PAX, Ladies and Rookies boards; each driver's place and how it moved, total with
     drops, events and every event's points, dropped ones struck through. -->
<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getStandings, listSeasons } from '../../api/standings.js';
import PageHeader from '../../components/PageHeader.vue';
import {
  BOARDS,
  classGroups,
  movement,
  pointsText,
  rulesText,
  searchEntries,
} from '../../domain/standings.js';
import { useSiteStore } from '../../stores/site.js';

const route = useRoute();
const router = useRouter();
const site = useSiteStore();

/** @type {import('vue').Ref<{ year: number, name: string }[]>} */
const seasons = ref([]);
/** @type {import('vue').Ref<import('../../api/standings.js').SeasonStandings | null>} */
const data = ref(null);
/** @type {import('vue').Ref<'loading' | 'ready' | 'none' | 'missing' | 'error'>} */
const status = ref('loading');
const query = ref('');

/** @typedef {import('../../domain/standings.js').BoardName} BoardName */

/** The board in the address (`?board=pax`) if this season shows it, or the class board. */
const board = computed(() => {
  const b = String(route.query.board ?? '');
  if (b === 'pax') return 'pax';
  // Ladies and Rookies only when this season has anyone on them (as their tabs), else Class.
  if ((b === 'ladies' || b === 'rookie') && (data.value?.boards[b]?.length ?? 0) > 0) return b;
  return 'class';
});
/** The class in the address, if this season has it; another season's class means no filter. */
const classFilter = computed(() => {
  const c = String(route.query.class ?? '');
  return data.value?.boards.class.some((e) => e.classKey === c) ? c : '';
});

/** Counts loads, so an answer for a season the person already left can't replace a newer one. */
let loads = 0;

async function load() {
  const mine = ++loads;
  status.value = 'loading';
  try {
    const list = (await listSeasons()).seasons;
    if (mine !== loads) return;
    seasons.value = list;
    const asked = Number(route.params.year);
    const year = route.params.year ? asked : seasons.value[0]?.year;
    if (!year) {
      status.value = 'none';
      return;
    }
    const got = await getStandings(year);
    if (mine !== loads) return;
    data.value = got;
    status.value = 'ready';
  } catch (err) {
    if (mine !== loads) return;
    status.value = /** @type {any} */ (err)?.status === 404 ? 'missing' : 'error';
  }
}
watch(() => route.params.year, load, { immediate: true });

/** The boards that have anyone on them (class and PAX always). */
const tabs = computed(() =>
  BOARDS.filter((b) => b.id === 'class' || b.id === 'pax' || (data.value?.boards[b.id]?.length ?? 0) > 0),
);

/** @param {Record<string, string | undefined>} changes */
function setQuery(changes) {
  const next = { ...route.query, ...changes };
  for (const k of Object.keys(next)) if (!next[k]) delete next[k];
  router.replace({ query: next });
}

const entries = computed(() => searchEntries(data.value?.boards[board.value] ?? [], query.value));
const classes = computed(() =>
  classGroups(data.value?.boards.class ?? []).map((g) => g.classKey),
);
/** The tables to show: one per class on the class board, else one. */
const tables = computed(() => {
  if (board.value !== 'class') return [{ classKey: '', entries: entries.value }];
  return classGroups(entries.value).filter((g) => !classFilter.value || g.classKey === classFilter.value);
});

const title = computed(() =>
  data.value ? data.value.season.name || `${data.value.year} season` : 'Season standings',
);
const rules = computed(() => (data.value ? rulesText(data.value.season, board.value) : ''));

/** @param {import('../../api/standings.js').StandingsEvent} e @param {number} i */
const eventLabel = (e, i) => (e.eventNumber ? `#${e.eventNumber}` : `${i + 1}`);
/** @param {string} date */
const shortDate = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** @param {number} ms */
const updated = (ms) =>
  new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** @param {import('../../domain/standings.js').StandingsEntry} e */
function moveText(e) {
  const m = movement(e);
  if (m.dir === 'up') return { text: `▲${m.by}`, label: `up ${m.by}`, cls: 'up' };
  if (m.dir === 'down') return { text: `▼${m.by}`, label: `down ${m.by}`, cls: 'down' };
  if (m.dir === 'new') return { text: 'new', label: 'new this event', cls: 'new' };
  return { text: '–', label: 'no change', cls: 'same' };
}

/** @param {number} year */
const pickSeason = (year) => router.push({ path: `/standings/${year}`, query: route.query });
</script>

<template>
  <section class="standings-page stack" data-testid="standings">
    <PageHeader
      :title="title"
      :description="`Season standings for ${site.club?.name ?? 'the club'}, worked out by AXti.me RM`"
    />

    <p v-if="status === 'loading'" class="muted">Loading…</p>
    <p v-else-if="status === 'error'" class="alert" role="alert">
      The standings can't be loaded right now. Try again in a moment.
    </p>
    <div v-else-if="status === 'none'" class="empty">
      <p>No season standings yet.</p>
      <p class="muted">They show here once the club's timing computer sends them from AXti.me RM.</p>
    </div>
    <div v-else-if="status === 'missing'" class="empty">
      <p>There are no standings for that season.</p>
      <p v-if="seasons.length">
        <RouterLink :to="`/standings/${seasons[0].year}`">See {{ seasons[0].name || `${seasons[0].year} season` }}</RouterLink>
      </p>
    </div>

    <template v-else-if="data">
      <div class="controls">
        <label v-if="seasons.length > 1" class="season-pick">
          <span class="visually-hidden">Season</span>
          <select :value="data.year" @change="pickSeason(Number(/** @type {HTMLSelectElement} */ ($event.target).value))">
            <option v-for="s in seasons" :key="s.year" :value="s.year">{{ s.name || `${s.year} season` }}</option>
          </select>
        </label>
        <div class="board-tabs" role="tablist" aria-label="Board">
          <button
            v-for="b in tabs"
            :key="b.id"
            class="btn"
            :class="{ 'btn-primary': board === b.id }"
            type="button"
            role="tab"
            :aria-selected="board === b.id"
            @click="setQuery({ board: b.id === 'class' ? undefined : b.id, class: undefined })"
          >
            {{ b.label }}
          </button>
        </div>
        <label class="search">
          <span class="visually-hidden">Find a driver</span>
          <input v-model="query" type="search" placeholder="Find a driver" autocomplete="off" />
        </label>
      </div>

      <div v-if="board === 'class' && classes.length > 1" class="class-tabs">
        <button
          v-for="c in ['', ...classes]"
          :key="c || 'all'"
          class="btn btn-small"
          :class="{ 'btn-primary': classFilter === c }"
          type="button"
          :aria-pressed="classFilter === c"
          @click="setQuery({ class: c || undefined })"
        >
          {{ c || 'All classes' }}
        </button>
      </div>

      <p class="muted meta">
        <template v-if="rules">{{ rules }} </template>
        {{ data.events.length }} {{ data.events.length === 1 ? 'event' : 'events' }} so far · updated
        {{ updated(data.updatedAt) }}
      </p>

      <p v-if="!tables.some((t) => t.entries.length)" class="muted">
        {{ query ? `No driver matches “${query}”.` : 'Nobody on this board yet.' }}
      </p>

      <section v-for="t in tables" :key="t.classKey" class="board" :aria-label="t.classKey ? `Class ${t.classKey}` : `${board} standings`">
        <h2 v-if="t.classKey" class="class-name">{{ t.classKey }}</h2>
        <div v-if="t.entries.length" class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th scope="col" class="col-place">Pos</th>
                <th scope="col" class="col-name">Driver</th>
                <th scope="col" class="col-num">Points</th>
                <th scope="col" class="col-num col-events">Events</th>
                <th v-for="(e, i) in data.events" :key="i" scope="col" class="col-num col-event">
                  <RouterLink v-if="e.url" :to="e.url" :title="`${e.name} · ${e.date}`">{{ eventLabel(e, i) }}</RouterLink>
                  <span v-else :title="`${e.name} · ${e.date}`">{{ eventLabel(e, i) }}</span>
                  <span class="event-date">{{ shortDate(e.date) }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="e in t.entries" :key="`${e.classKey}:${e.rank}:${e.name}`" :class="{ unqualified: !e.qualified }">
                <td class="col-place">
                  <span class="place">{{ e.rank }}</span>
                  <span class="move" :class="moveText(e).cls" :aria-label="moveText(e).label">{{ moveText(e).text }}</span>
                </td>
                <th scope="row" class="col-name">
                  {{ e.name }}
                  <span v-if="!e.qualified" class="tag">not yet qualified</span>
                </th>
                <td class="col-num total">
                  {{ pointsText(e.totalWithDropsE3) }}
                  <span v-if="e.totalWithDropsE3 !== e.totalE3" class="all" :title="'Every event'">{{ pointsText(e.totalE3) }}</span>
                </td>
                <td class="col-num col-events">{{ e.eventCount }}</td>
                <td
                  v-for="(p, i) in e.points"
                  :key="i"
                  class="col-num col-event"
                  :class="{ dropped: e.dropped.includes(i) }"
                >
                  <template v-if="p !== null">
                    <s v-if="e.dropped.includes(i)" title="Dropped">{{ pointsText(p) }}</s>
                    <template v-else>{{ pointsText(p) }}</template>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <p class="muted legend">
        Points shows the total with drops; the smaller number under it counts every event.
        <s>Struck-through</s> points are dropped. ▲▼ show the move since the event before.
      </p>
    </template>
  </section>
</template>

<style scoped>
.standings-page {
  max-width: 90rem;
}
.empty {
  padding: var(--space-5);
  border: var(--border-width) dashed var(--color-border);
  border-radius: var(--radius-2);
}
.empty p {
  margin: 0;
}
.empty p + p {
  margin-top: var(--space-2);
}
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.board-tabs,
.class-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.btn-small {
  min-height: 2.25rem;
  padding: var(--space-1) var(--space-3);
}
.search {
  flex: 1 1 12rem;
  max-width: 20rem;
  margin-left: auto;
}
.search input {
  width: 100%;
}
.meta,
.legend {
  margin: 0;
  font-size: var(--font-size-1);
}
.board {
  display: grid;
  gap: var(--space-2);
}
.class-name {
  margin: 0;
  font-size: var(--font-size-3);
}

/* The event columns scroll sideways under a fixed place and name. */
.table-wrap {
  overflow-x: auto;
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-2);
  background: var(--color-surface);
}
.table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-variant-numeric: tabular-nums;
}
.table th,
.table td {
  padding: var(--space-2) var(--space-3);
  border-bottom: var(--border-width) solid var(--color-border-subtle);
  text-align: left;
  white-space: nowrap;
}
.table thead th {
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
  font-weight: 600;
  vertical-align: bottom;
}
.table tbody tr:last-child > * {
  border-bottom: 0;
}
.table tbody tr:hover > * {
  background: var(--color-surface-2);
}
.col-place,
.col-name {
  position: sticky;
  z-index: 1;
  background: var(--color-surface);
}
.col-place {
  left: 0;
  box-sizing: border-box;
  width: 4.5rem;
  min-width: 4.5rem;
}
/* .table th sets nowrap; long names wrap here instead of widening the fixed column. */
.table .col-name {
  left: 4.5rem;
  width: 14rem;
  min-width: 10rem;
  max-width: 16rem;
  white-space: normal;
  font-weight: 600;
  border-right: var(--border-width) solid var(--color-border-subtle);
}
.table .col-num {
  text-align: right;
}
.col-event a {
  font-weight: 700;
}
.event-date {
  display: block;
  font-weight: 400;
  font-size: var(--font-size-0);
}
.place {
  display: inline-block;
  min-width: 1.5rem;
  font-weight: 800;
}
.move {
  margin-left: var(--space-1);
  font-size: var(--font-size-0);
  font-weight: 700;
}
.move.up {
  color: var(--color-ok);
}
.move.down {
  color: var(--color-danger);
}
.move.new,
.move.same {
  color: var(--color-text-muted);
}
.total {
  font-weight: 800;
}
.all {
  display: block;
  font-size: var(--font-size-0);
  font-weight: 400;
  color: var(--color-text-muted);
}
.dropped {
  color: var(--color-text-muted);
}
.table .unqualified > * {
  color: var(--color-text-muted);
}
.tag {
  display: block;
  font-size: var(--font-size-0);
  font-weight: 400;
}
@media print {
  .controls,
  .class-tabs {
    display: none;
  }
  .table-wrap {
    overflow: visible;
  }
}
</style>
