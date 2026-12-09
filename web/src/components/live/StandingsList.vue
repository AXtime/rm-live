<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Standings cards for one view (LV-06): place, overall-class-PAX places, car, class, name, time
     and gaps. Drivers without a time show DNS. Cards move to their new place when a run changes
     the order (LV-07). -->
<script setup>
import { driverName, formatGap, formatTime } from '../../domain/results.js';

defineProps({
  /** @type {import('vue').PropType<import('../../domain/results.js').Standing[]>} */
  rows: { type: Array, required: true },
  /** @type {import('vue').PropType<Set<number>>} */
  watched: { type: Set, required: true },
});
defineEmits(['select']);
</script>

<template>
  <TransitionGroup tag="ol" name="standing" class="standings" data-testid="standings">
    <li v-for="row in rows" :id="`driver-${row.driver.id}`" :key="row.driver.id">
      <button
        class="standing"
        :class="{ 'standing-watched': watched.has(row.driver.id) }"
        type="button"
        @click="$emit('select', row.driver.id)"
      >
        <span class="standing-rank">{{ row.rank || '–' }}</span>
        <span class="standing-main">
          <span class="standing-name">{{ driverName(row.driver) }}</span>
          <span class="muted standing-sub">
            #{{ row.driver.carNumber }} · {{ row.driver.className }} ·
            {{ row.driver.rankOverall || '–' }}-{{ row.driver.rankClass || '–' }}-{{ row.driver.rankPax || '–' }}
          </span>
        </span>
        <span class="standing-time">
          <span class="mono">{{ formatTime(row.timeMs) || 'DNS' }}</span>
          <span v-if="row.rank > 1" class="muted mono standing-gap">
            {{ formatGap(row.gapMs) }} / {{ formatGap(row.gapPrevMs) || '0.000' }}
          </span>
        </span>
      </button>
    </li>
  </TransitionGroup>
</template>

<style scoped>
.standings {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}
.standing {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  width: 100%;
  min-height: var(--tap-target);
  padding: var(--space-2) var(--space-3);
  border: var(--border-width) solid var(--color-border-subtle);
  border-radius: var(--radius-2);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  text-align: start;
  cursor: pointer;
}
.standing-watched {
  border-color: var(--color-accent);
}
.standing-rank {
  min-width: 2ch;
  font-size: var(--font-size-3);
  font-weight: 700;
  text-align: center;
}
.standing-main {
  display: grid;
  flex: 1;
  min-width: 0;
}
.standing-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.standing-sub,
.standing-gap {
  font-size: var(--font-size-0);
}
.standing-time {
  display: grid;
  justify-items: end;
}
.standing-move {
  transition: transform 0.4s ease;
}
@media (prefers-reduced-motion: reduce) {
  .standing-move {
    transition: none;
  }
}
</style>
