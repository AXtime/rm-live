<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The Classes view: the top time large, then every class as a card with its first six drivers
     ("All 12 in SS" shows the rest). Classes with times come first. On a phone one class shows at
     a time, with Previous and Next. -->
<script setup>
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { driverName, formatGap, formatTime, standings } from '../../domain/results.js';
import { boardGroups } from '../../domain/resultsViews.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant[]>} */
  participants: { type: Array, required: true },
  /** Class groups in name order. */
  /** @type {import('vue').PropType<string[]>} */
  groups: { type: Array, required: true },
  /** @type {import('vue').PropType<Set<number>>} */
  watched: { type: Set, required: true },
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant | null>} */
  top: { type: Object, default: null },
  topMs: { type: Number, default: 0 },
});
defineEmits(['select']);

const CARD_ROWS = 6;
const cards = computed(() =>
  boardGroups(props.participants, props.groups).map((g) => ({
    ...g,
    rows: standings(props.participants, 'class', g.group),
  })),
);
/** Classes opened to show every driver. */
const opened = ref(new Set());
/** @param {string} group */
function toggle(group) {
  const next = new Set(opened.value);
  if (next.has(group)) next.delete(group);
  else next.add(group);
  opened.value = next;
}

// The phone pager follows a class by name, so a class that gets its first time (and moves up
// the list) stays the one shown.
const currentKey = ref('');
watch(
  cards,
  (list) => {
    if (!list.some((c) => c.group === currentKey.value)) currentKey.value = list[0]?.group ?? '';
  },
  { immediate: true },
);
const index = computed(() => cards.value.findIndex((c) => c.group === currentKey.value));
/** @param {number} step */
function go(step) {
  const next = cards.value[index.value + step];
  if (next) currentKey.value = next.group;
}
</script>

<template>
  <div class="class-board stack" data-testid="class-board">
    <section v-if="top" class="card hero" aria-labelledby="board-ttod">
      <h2 id="board-ttod" class="hero-label muted">Top time of the day</h2>
      <p class="hero-time mono">{{ formatTime(topMs) }}</p>
      <button class="btn-link hero-who" type="button" @click="$emit('select', top.id)">
        <span class="car-number">#{{ top.carNumber }}</span> {{ driverName(top) }}
        <span class="muted">{{ top.className }}</span>
      </button>
    </section>

    <nav v-if="cards.length > 1" class="pager" aria-label="Class">
      <button
        class="btn icon-btn"
        type="button"
        aria-label="Previous class"
        :disabled="index <= 0"
        @click="go(-1)"
      >
        <ChevronLeft :size="18" aria-hidden="true" />
      </button>
      <label class="visually-hidden" for="board-class">Class</label>
      <select id="board-class" v-model="currentKey">
        <option v-for="c in cards" :key="c.group" :value="c.group">
          {{ c.group }} ({{ c.size }})
        </option>
      </select>
      <button
        class="btn icon-btn"
        type="button"
        aria-label="Next class"
        :disabled="index >= cards.length - 1"
        @click="go(1)"
      >
        <ChevronRight :size="18" aria-hidden="true" />
      </button>
    </nav>

    <div class="cards">
      <section
        v-for="c in cards"
        :key="c.group"
        class="card class-card"
        :class="{ current: c.group === currentKey, waiting: !c.timed }"
        :aria-label="`Class ${c.group}`"
        :data-class="c.group"
      >
        <header class="card-head">
          <h2>{{ c.group }}</h2>
          <span class="muted">{{ c.size }} {{ c.size === 1 ? 'driver' : 'drivers' }}</span>
        </header>
        <p v-if="!c.timed" class="muted waiting-names">
          No times yet:
          <template v-for="(r, i) in c.rows" :key="r.driver.id">
            <button class="btn-link" type="button" @click="$emit('select', r.driver.id)">
              <span class="car-number">#{{ r.driver.carNumber }}</span> {{ driverName(r.driver) }}
            </button><template v-if="i < c.rows.length - 1">, </template>
          </template>
        </p>
        <template v-else>
          <ol class="card-rows">
            <li
              v-for="r in opened.has(c.group) ? c.rows : c.rows.slice(0, CARD_ROWS)"
              :key="r.driver.id"
              :class="{ watched: watched.has(r.driver.id) }"
            >
              <span class="place">{{ r.rank || '–' }}</span>
              <button class="btn-link who" type="button" @click="$emit('select', r.driver.id)">
                <span class="car-number">#{{ r.driver.carNumber }}</span> {{ driverName(r.driver) }}
              </button>
              <span class="time mono">{{ formatTime(r.timeMs) || (r.driver.totalRuns ? 'No time' : 'DNS') }}</span>
              <span class="gap mono muted">{{ r.rank > 1 ? formatGap(r.gapPrevMs) || '+0.000' : '' }}</span>
            </li>
          </ol>
          <button
            v-if="c.rows.length > CARD_ROWS"
            class="btn-link more"
            type="button"
            :aria-expanded="opened.has(c.group)"
            @click="toggle(c.group)"
          >
            {{ opened.has(c.group) ? `Top ${CARD_ROWS} in ${c.group}` : `All ${c.rows.length} in ${c.group}` }}
          </button>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  gap: var(--space-1);
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
}
.hero-label {
  margin: 0;
  font-size: var(--font-size-1);
  font-weight: 600;
}
.hero-time {
  margin: 0;
  font-size: var(--font-size-6);
  font-weight: 700;
  line-height: 1.1;
}
.hero-who {
  justify-self: start;
  font-size: var(--font-size-3);
  color: var(--color-text);
  text-decoration: none;
}
.pager {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.pager select {
  flex: 1;
}
.cards {
  display: grid;
  gap: var(--space-4);
}
/* A phone shows the class the pager picks. */
.class-card:not(.current) {
  display: none;
}
@media (min-width: 40rem) {
  .pager {
    display: none;
  }
  .class-card:not(.current) {
    display: block;
  }
  .cards {
    grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
    align-items: start;
  }
}
.class-card.waiting {
  border-style: dashed;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.card-head h2 {
  margin: 0;
}
.card-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
.card-rows li {
  display: grid;
  grid-template-columns: 2ch minmax(0, 1fr) auto 4.5rem;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--tap-target);
  border-top: var(--border-width) solid var(--color-border-subtle);
}
.card-rows li.watched {
  box-shadow: inset var(--space-1) 0 0 var(--color-accent);
  padding-inline-start: var(--space-2);
}
.place {
  font-weight: 700;
  text-align: end;
}
.who {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: start;
  color: var(--color-text);
  text-decoration: none;
}
.time {
  font-weight: 700;
}
.gap {
  font-size: var(--font-size-1);
  text-align: end;
}
.more {
  min-height: var(--tap-target);
}
.waiting-names {
  margin: 0;
  line-height: 2;
}
</style>
