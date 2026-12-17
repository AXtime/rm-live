<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The top of the latest season's standings on the club home: PAX top five, or each class's
     leader. The standings page has the rest. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { getStandings } from '../../api/standings.js';
import { standingsPeek } from '../../domain/clubHome.js';
import { movement, pointsText } from '../../domain/standings.js';

const props = defineProps({
  year: { type: Number, required: true },
  name: { type: String, default: '' },
});

/** @type {import('vue').Ref<import('../../api/standings.js').SeasonStandings | null>} */
const data = ref(null);
/** @type {import('vue').Ref<'pax' | 'class'>} */
const board = ref('pax');

onMounted(async () => {
  try {
    data.value = await getStandings(props.year);
    if (!data.value.boards.pax?.length) board.value = 'class';
  } catch {
    // Standings are extra: the card stays hidden.
  }
});

const boards = computed(() =>
  /** @type {('pax' | 'class')[]} */ (['pax', 'class']).filter((b) => data.value?.boards[b]?.length),
);
const rows = computed(() =>
  data.value
    ? standingsPeek(data.value.boards, board.value).map((e) => ({ ...e, move: movement(e) }))
    : [],
);
const title = computed(() => props.name || `${props.year} season`);
/** @param {{ dir: string, by: number }} m */
const moveText = (m) =>
  m.dir === 'up' ? `▲ ${m.by}` : m.dir === 'down' ? `▼ ${m.by}` : m.dir === 'new' ? 'new' : '';
/** @param {{ dir: string, by: number }} m */
const moveLabel = (m) =>
  m.dir === 'up' ? `up ${m.by}` : m.dir === 'down' ? `down ${m.by}` : m.dir === 'new' ? 'new this event' : 'no change';
</script>

<template>
  <section v-if="rows.length" class="peek" aria-labelledby="peek-h" data-testid="standings-peek">
    <div class="peek-head">
      <h2 id="peek-h">{{ title }}</h2>
      <fieldset v-if="boards.length > 1" class="segmented">
        <legend class="visually-hidden">Board</legend>
        <button type="button" :aria-pressed="board === 'pax'" @click="board = 'pax'">PAX</button>
        <button type="button" :aria-pressed="board === 'class'" @click="board = 'class'">Class leaders</button>
      </fieldset>
    </div>
    <ol class="peek-list">
      <li v-for="r in rows" :key="`${r.classKey}:${r.name}`">
        <span class="peek-rank" :class="{ first: r.rank === 1 && board === 'pax' }">{{ board === 'pax' ? r.rank : '' }}</span>
        <span class="peek-name">{{ r.name }} <span class="muted">{{ r.classKey }}</span></span>
        <span class="peek-move" :class="r.move.dir" :aria-label="moveLabel(r.move)">{{ moveText(r.move) }}</span>
        <span class="peek-pts mono">{{ pointsText(r.totalWithDropsE3) }}</span>
      </li>
    </ol>
    <RouterLink class="peek-more" :to="`/standings/${year}`">Full standings</RouterLink>
  </section>
</template>

<style scoped>
.peek {
  background: var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-3);
  overflow: hidden;
}
.peek-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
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
  padding: 3px; /* tokens-ok: inset of the selected segment */
  border-radius: var(--radius-2);
  background: var(--color-surface-2);
}
.segmented button {
  min-height: 1.75rem;
  padding: 0 var(--space-2);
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
.peek-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.peek-list li {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-4);
  border-top: var(--border-width) solid var(--color-border-subtle);
}
.peek-rank {
  min-width: 1.5rem;
  font-weight: 800;
}
.peek-rank.first {
  color: var(--color-accent);
}
.peek-name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
}
.peek-name .muted {
  font-weight: 400;
  font-size: var(--font-size-1);
}
.peek-move {
  font-size: var(--font-size-0);
}
.peek-move.up {
  color: var(--color-ok);
}
.peek-move.new {
  color: var(--color-text-muted);
}
.peek-move.down {
  color: var(--color-danger);
}
.peek-pts {
  min-width: 3.5rem;
  text-align: right;
}
.peek-more {
  display: block;
  padding: var(--space-3) var(--space-4);
  border-top: var(--border-width) solid var(--color-border-subtle);
  font-weight: 600;
  text-decoration: none;
}
</style>
