<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's events, one season at a time (PB-04, PB-05): number, date, name, place and who
     set the top time. Each row opens the event's results. -->
<script setup>
import { computed, ref, watch } from 'vue';
import { listSeasonEvents } from '../../api/events.js';
import { loadedSeasons } from '../../domain/clubHome.js';
import { driverName, formatTime } from '../../domain/results.js';

const props = defineProps({
  /** Every season, latest first, with counts (a club may have hundreds of events). */
  /** @type {import('vue').PropType<import('../../api/events.js').EventSeason[]>} */
  seasons: { type: Array, required: true },
  /** The newest events, already loaded: seasons they hold whole aren't asked for again. */
  /** @type {import('vue').PropType<import('../../api/events.js').EventSummary[]>} */
  events: { type: Array, required: true },
  /** Today in the club's time zone: every event that day is marked live. */
  today: { type: String, default: '' },
});

// Past this many seasons the buttons would wrap over several lines: a list to pick from instead.
const MAX_BUTTONS = 6;

/** Each season's events once loaded, by season. */
const bySeason = ref(loadedSeasons(props.events, props.seasons));
const season = ref(props.seasons[0]?.season ?? '');
const status = ref(/** @type {'ready' | 'loading' | 'error'} */ ('ready'));
const shown = computed(() => bySeason.value.get(season.value) ?? []);

/** Load the chosen season's events, unless they are here already. @param {string} s */
async function load(s) {
  if (bySeason.value.has(s)) {
    status.value = 'ready';
    return;
  }
  status.value = 'loading';
  try {
    const { events } = await listSeasonEvents(s);
    bySeason.value.set(s, events);
    if (season.value === s) status.value = 'ready';
  } catch {
    if (season.value === s) status.value = 'error';
  }
}
watch(season, load, { immediate: true });

/** @param {import('../../api/events.js').EventSummary} e */
const label = (e) =>
  e.name || [e.seasonName, e.eventNumber ? `#${e.eventNumber}` : ''].filter(Boolean).join(' ');
/** @param {string} date */
const shortDate = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
</script>

<template>
  <section id="events" class="season-events" aria-labelledby="events-h" data-testid="club-events">
    <div class="se-head">
      <h2 id="events-h">Events</h2>
      <fieldset v-if="seasons.length > 1 && seasons.length <= MAX_BUTTONS" class="segmented">
        <legend class="visually-hidden">Season</legend>
        <button
          v-for="s in seasons"
          :key="s.season"
          type="button"
          :aria-pressed="s.season === season"
          @click="season = s.season"
        >
          {{ s.season }}
        </button>
      </fieldset>
      <label v-else-if="seasons.length > MAX_BUTTONS" class="se-pick">
        <span class="visually-hidden">Season</span>
        <select v-model="season" data-testid="season-select">
          <option v-for="s in seasons" :key="s.season" :value="s.season">
            {{ s.season }} ({{ s.events }} {{ s.events === 1 ? 'event' : 'events' }})
          </option>
        </select>
      </label>
    </div>
    <p v-if="status === 'loading'" class="se-note muted">Loading {{ season }}…</p>
    <p v-else-if="status === 'error'" class="se-note alert" role="alert">
      The {{ season }} events can't be loaded right now.
      <button type="button" class="btn-link" @click="load(season)">Try again</button>
    </p>
    <ul v-else class="se-list">
      <li v-for="e in shown" :key="e.pathId">
        <RouterLink class="se-row" :class="{ 'is-live': e.date === today }" :to="`/e/${e.pathId}`">
          <span class="se-num" aria-hidden="true">{{ e.eventNumber || '–' }}</span>
          <span class="se-name">
            {{ label(e) }}
            <span v-if="e.date === today" class="se-live">Live</span>
          </span>
          <span class="se-date muted">{{ shortDate(e.date) }}<span class="se-where-inline"><template v-if="e.locationName"> · {{ e.locationName }}</template></span></span>
          <span class="se-where muted">{{ e.locationName }}</span>
          <span class="se-top">
            <template v-if="e.topTime">
              <span class="se-top-name">{{ driverName(e.topTime) }}</span>
              <span class="mono muted">{{ formatTime(e.topTime.ms) }}</span>
            </template>
          </span>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.season-events {
  background: var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-3);
  overflow: hidden;
}
.se-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-3);
}
h2 {
  flex: 1;
  margin: 0;
  font-size: var(--font-size-3);
}
.segmented {
  display: inline-flex;
  min-width: 0;
  margin: 0;
  border: 0;
  flex-wrap: wrap;
  padding: 3px; /* tokens-ok: inset of the selected segment */
  border-radius: var(--radius-2);
  background: var(--color-surface-2);
}
.segmented button {
  min-height: 2rem;
  padding: 0 var(--space-3);
  border: 0;
  border-radius: var(--radius-1);
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: var(--font-size-1);
}
.segmented button[aria-pressed="true"] {
  background: var(--color-surface);
  color: var(--color-text);
  font-weight: 700;
}
.se-pick select {
  font-size: var(--font-size-1);
}
.se-note {
  margin: 0;
  padding: var(--space-3) var(--space-4) var(--space-4);
  font-size: var(--font-size-1);
}
.se-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
/* Phone: number, then name over date and place, then the top time. */
.se-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas:
    "num name top"
    "num date top";
  align-items: center;
  column-gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-top: var(--border-width) solid var(--color-border-subtle);
  color: var(--color-text);
  text-decoration: none;
}
.se-row:hover {
  background: var(--color-surface-2);
}
.se-num {
  grid-area: num;
  display: inline-grid;
  place-items: center;
  min-width: 2rem;
  height: 2rem;
  padding: 0 var(--space-1);
  border-radius: var(--radius-1);
  background: var(--color-surface-2);
  font-weight: 800;
  font-size: var(--font-size-1);
}
.is-live .se-num {
  background: var(--color-accent);
  color: var(--color-accent-text);
}
.se-name {
  grid-area: name;
  font-weight: 700;
}
.se-live {
  margin-left: var(--space-1);
  color: var(--color-live);
  font-size: var(--font-size-0);
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.se-date {
  grid-area: date;
  font-size: var(--font-size-1);
}
.se-where {
  display: none;
}
.se-top {
  grid-area: top;
  display: grid;
  justify-items: end;
  font-size: var(--font-size-1);
}
.se-top-name {
  display: none;
}
/* Wide: one line per event, in columns. */
@media (min-width: 48rem) {
  .se-row {
    grid-template-columns: 2.5rem 8.5rem minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.2fr);
    grid-template-areas: "num date name where top";
  }
  .se-date {
    font-size: var(--font-size-2);
  }
  .se-where-inline {
    display: none;
  }
  .se-where {
    display: block;
    grid-area: where;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .se-top {
    display: flex;
    justify-content: flex-start;
    gap: var(--space-2);
    font-size: var(--font-size-2);
  }
  .se-top-name {
    display: inline;
  }
}
</style>
