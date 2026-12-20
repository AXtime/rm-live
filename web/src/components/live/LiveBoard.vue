<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The Live view: the drivers you follow as cards (place, best, last run, gap ahead), what the
     latest finishes did ("Now P3 in SS", ▲2), the results (the default slot) and the top times
     (the `side` slot). On a laptop the finishes and top times sit beside the results. -->
<script setup>
import { StarOff } from '@lucide/vue';
import { computed, ref } from 'vue';
import { driverName, formatTime, penaltyText } from '../../domain/results.js';

const props = defineProps({
  /** @type {import('vue').PropType<ReturnType<typeof import('../../domain/resultsViews.js').followCards>>} */
  follows: { type: Array, required: true },
  /** @type {import('vue').PropType<ReturnType<typeof import('../../domain/resultsViews.js').latestFinishes>>} */
  finishes: { type: Array, required: true },
});
defineEmits(['select', 'unwatch']);

/** A phone shows the latest three until "More finishes". */
const PHONE_FINISHES = 3;
const allFinishes = ref(false);
const more = computed(() => props.finishes.length > PHONE_FINISHES);

/** @param {import('../../domain/results.js').Run} run */
const runText = (run) => (run.penalty ? penaltyText(run) : formatTime(run.totalMs));
</script>

<template>
  <div class="live-board">
    <section class="following stack" aria-labelledby="following-title" data-testid="following">
      <h2 id="following-title">Following</h2>
      <p v-if="!follows.length" class="muted hint">
        Follow drivers from their details (tap a name) to see them here.
      </p>
      <div v-else class="follow-cards">
        <article v-for="f in follows" :key="f.driver.id" class="card follow-card" :data-id="f.driver.id">
          <header class="follow-head">
            <h3>
              <button class="btn-link" type="button" @click="$emit('select', f.driver.id)">
                <span class="car-number">#{{ f.driver.carNumber }}</span> {{ driverName(f.driver) }}
              </button>
            </h3>
            <span class="muted">{{ f.group }}</span>
            <button
              class="icon-btn"
              type="button"
              :aria-label="`Stop following #${f.driver.carNumber} ${driverName(f.driver)}`"
              @click="$emit('unwatch', f.driver.id)"
            >
              <StarOff :size="16" aria-hidden="true" />
            </button>
          </header>
          <dl class="follow-facts">
            <div>
              <dt>Class</dt>
              <dd class="big">
                <template v-if="f.place">P{{ f.place }}<span class="muted"> of {{ f.size }}</span></template>
                <template v-else>–</template>
              </dd>
            </div>
            <div>
              <dt>{{ f.usesPax ? 'Best PAX' : 'Best' }}</dt>
              <dd class="big mono">{{ formatTime(f.bestMs) || '–' }}</dd>
            </div>
            <div>
              <dt>Last run</dt>
              <dd class="mono">
                <span v-if="f.lastRun" :class="{ 'run-best': f.lastIsBest }">
                  {{ runText(f.lastRun) }}<span v-if="!f.lastRun.penalty && f.lastRun.cones" class="cones">{{ penaltyText(f.lastRun) }}</span>
                  <span v-if="f.lastIsBest" class="visually-hidden"> (best)</span>
                </span>
                <template v-else>–</template>
              </dd>
            </div>
          </dl>
          <p class="muted gap-note">{{ f.gapNote }}</p>
        </article>
      </div>
    </section>

    <section class="finishes card" aria-labelledby="finishes-title" data-testid="just-finished">
      <h2 id="finishes-title">Just finished</h2>
      <p v-if="!finishes.length" class="muted">No runs yet.</p>
      <ol v-else class="finish-list" :class="{ 'show-all': allFinishes }">
        <li v-for="f in finishes" :key="f.run.id">
          <span class="run-no muted">#{{ f.run.runNumber }}</span>
          <span class="finish-main">
            <button class="btn-link finish-who" type="button" @click="$emit('select', f.driver.id)">
              <span class="car-number">#{{ f.driver.carNumber }}</span> {{ driverName(f.driver) }}
            </button>
            <span class="muted finish-note">
              {{ f.note }}
              <span v-if="f.move > 0" class="move up"><span aria-hidden="true">▲{{ f.move }}</span><span class="visually-hidden">, up {{ f.move }}</span></span>
              <span v-else-if="f.move < 0" class="move down"><span aria-hidden="true">▼{{ -f.move }}</span><span class="visually-hidden">, down {{ -f.move }}</span></span>
            </span>
          </span>
          <span class="mono finish-time" :class="{ 'run-best': f.isBest, penalty: f.run.penalty }">
            {{ runText(f.run) }}<span v-if="!f.run.penalty && f.run.cones" class="cones">{{ penaltyText(f.run) }}</span>
            <span v-if="f.isBest" class="visually-hidden"> (best)</span>
          </span>
        </li>
      </ol>
      <button
        v-if="more"
        class="btn-link more-finishes"
        type="button"
        :aria-expanded="allFinishes"
        @click="allFinishes = !allFinishes"
      >
        {{ allFinishes ? 'Fewer finishes' : 'More finishes' }}
      </button>
    </section>

    <div class="board-list stack"><slot /></div>
    <div class="board-side stack"><slot name="side" /></div>
  </div>
</template>

<style scoped>
.live-board {
  display: grid;
  gap: var(--space-4);
  grid-template-areas: 'following' 'finishes' 'list' 'side';
  grid-template-columns: minmax(0, 1fr);
}
.following {
  grid-area: following;
}
.finishes {
  grid-area: finishes;
}
.board-list {
  grid-area: list;
}
.board-side {
  grid-area: side;
}
@media (min-width: 64rem) {
  .live-board {
    grid-template-areas: 'following finishes' 'list finishes' 'list side';
    grid-template-columns: minmax(0, 1fr) 22rem;
    grid-template-rows: auto auto 1fr;
    align-items: start;
  }
}
.following h2,
.finishes h2 {
  margin: 0;
  font-size: var(--font-size-3);
}
.hint {
  margin: 0;
}
/* A phone scrolls the cards sideways; wider, they wrap into columns. */
.follow-cards {
  position: relative;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(16rem, 85%);
  gap: var(--space-3);
  overflow-x: auto;
  scroll-snap-type: x mandatory;
}
@media (min-width: 40rem) {
  .follow-cards {
    grid-auto-flow: row;
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
    overflow: visible;
  }
}
.follow-card {
  display: grid;
  gap: var(--space-2);
  scroll-snap-align: start;
}
.follow-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: var(--space-2);
  align-items: center;
}
.follow-head h3 {
  margin: 0;
  font-size: var(--font-size-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.follow-head .btn-link {
  color: var(--color-text);
  text-decoration: none;
}
.follow-facts {
  display: grid;
  grid-template-columns: repeat(3, auto);
  justify-content: space-between;
  gap: var(--space-2);
  margin: 0;
}
.follow-facts dt {
  color: var(--color-text-muted);
  font-size: var(--font-size-0);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.follow-facts dd {
  margin: 0;
}
.big {
  font-size: var(--font-size-3);
  font-weight: 700;
  white-space: nowrap;
}
@media (min-width: 40rem) {
  .big {
    font-size: var(--font-size-4);
  }
}
.gap-note {
  margin: 0;
  font-size: var(--font-size-1);
}
.finish-list {
  list-style: none;
  margin: var(--space-2) 0 0;
  padding: 0;
  display: grid;
}
.finish-list li {
  display: grid;
  grid-template-columns: 3.5ch minmax(0, 1fr) auto;
  gap: var(--space-2);
  align-items: start;
  padding-block: var(--space-2);
  border-top: var(--border-width) solid var(--color-border-subtle);
}
@media (max-width: 63.99rem) {
  .finish-list:not(.show-all) li:nth-child(n + 4) {
    display: none;
  }
}
@media (min-width: 64rem) {
  .more-finishes {
    display: none;
  }
}
.run-no {
  font-size: var(--font-size-0);
  padding-top: var(--space-1);
}
.finish-main {
  display: grid;
  min-width: 0;
}
.finish-who {
  justify-self: start;
  color: var(--color-text);
  text-decoration: none;
  text-align: start;
}
.finish-note {
  font-size: var(--font-size-1);
}
.finish-time {
  font-weight: 700;
}
.penalty {
  color: var(--color-text-muted);
}
/* The best run pops, as in the Table view's run columns. */
.run-best {
  padding: 0 var(--space-1);
  border-radius: var(--radius-1);
  background: var(--color-accent-soft);
  box-shadow: inset 0 0 0 var(--border-width) color-mix(in srgb, var(--color-accent) 60%, transparent);
  color: var(--color-accent);
}
.cones {
  margin-inline-start: var(--space-1);
  color: var(--color-warn);
  font-size: var(--font-size-0);
}
.move {
  margin-inline-start: var(--space-1);
  font-weight: 700;
}
.move.up {
  color: var(--color-ok);
}
.move.down {
  color: var(--color-danger);
}
.more-finishes {
  min-height: var(--tap-target);
}
</style>
