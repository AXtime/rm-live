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

/** @param {import('../../domain/results.js').Participant} d */
const carOf = (d) => [d.carYear, d.carMake, d.carModel].filter(Boolean).join(' ');
</script>

<template>
  <div class="standings-box">
    <!-- Wide enough (by the list's own width, so larger-text themes and the side column count),
       the standings are a table with column heads; narrower, cards. -->
    <div class="standings-head muted" aria-hidden="true">
      <span>Pos</span>
      <span>Driver</span>
      <span>Car</span>
      <span>Class</span>
      <span>O-C-P</span>
      <span class="standings-head-time">Time / gap</span>
    </div>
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
            <span class="muted standing-sub standing-narrow">
              #{{ row.driver.carNumber }} · {{ row.driver.className }} ·
              {{ row.driver.rankOverall || '–' }}-{{ row.driver.rankClass || '–' }}-{{ row.driver.rankPax || '–' }}
            </span>
            <span v-if="carOf(row.driver)" class="muted standing-sub standing-wide">{{ carOf(row.driver) }}</span>
          </span>
          <span class="standing-wide mono">#{{ row.driver.carNumber }}</span>
          <span class="standing-wide">{{ row.driver.className }}</span>
          <span class="standing-wide">
            {{ row.driver.rankOverall || '–' }}-{{ row.driver.rankClass || '–' }}-{{ row.driver.rankPax || '–' }}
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
  </div>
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
.standing-wide,
.standings-head {
  display: none;
}
.standings-box {
  container: standings / inline-size;
}
@container standings (min-width: 44rem) {
  .standings-head,
  .standing {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr) 4rem 4rem 6rem 9rem;
    gap: var(--space-3);
    align-items: center;
  }
  .standings-head {
    padding: 0 var(--space-3) var(--space-1);
    font-size: var(--font-size-0);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .standings-head-time {
    text-align: end;
  }
  .standings {
    gap: var(--space-1);
  }
  .standing-wide {
    display: inline;
  }
  .standing-main .standing-wide {
    display: block;
  }
  .standing-narrow {
    display: none;
  }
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
