<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- A multi-day event's combined results (L22): place, driver, each day's best and the combined
     time with its gaps, as RM placed them. Drivers of an earlier day who didn't come back are
     listed too, without a place, linking to the day they drove. -->
<script setup>
import { computed } from 'vue';
import { unplacedReason } from '../../domain/combined.js';
import { driverName, formatGap, formatTime } from '../../domain/results.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/combined.js').CombinedStanding[]>} */
  rows: { type: Array, required: true },
  /** @type {import('vue').PropType<import('../../domain/results.js').View>} */
  view: { type: String, required: true },
  /** How many days the board adds up (this day's number). */
  days: { type: Number, required: true },
  /** @type {import('vue').PropType<Set<number>>} */
  watched: { type: Set, required: true },
});
defineEmits(['select']);

/** Day 1 … day N, then the total; the table grows a column per day. */
const columns = computed(
  () => `3rem minmax(0, 1fr) 4rem repeat(${props.days}, 5.5rem) 9rem`,
);
</script>

<template>
  <div class="combined-box">
    <div class="combined-head muted" :style="{ gridTemplateColumns: columns }" aria-hidden="true">
      <span>Pos</span>
      <span>Driver</span>
      <span>Class</span>
      <span v-for="d in days" :key="d" class="combined-num">Day {{ d }}</span>
      <span class="combined-num">Combined</span>
    </div>
    <ol class="combined" data-testid="combined">
      <li v-for="row in rows" :id="`combined-${row.key}`" :key="row.key">
        <component
          :is="row.pathId ? 'RouterLink' : row.lastDay === days ? 'button' : 'div'"
          class="combined-row"
          :class="{
            'combined-watched': row.lastDay === days && watched.has(row.driver.id),
            'combined-gone': row.lastDay < days,
          }"
          :style="{ '--combined-columns': columns }"
          v-bind="row.pathId ? { to: `/e/${row.pathId}` } : row.lastDay === days ? { type: 'button' } : {}"
          v-on="row.lastDay === days ? { click: () => $emit('select', row.driver.id) } : {}"
        >
          <span class="combined-rank">{{ row.rank || '–' }}</span>
          <span class="combined-main">
            <span class="combined-name">{{ driverName(row.driver) }}</span>
            <span class="muted combined-sub combined-narrow">
              <span class="car-number">#{{ row.driver.carNumber }}</span> · {{ row.driver.className }} ·
              <template v-for="(ms, i) in row.dayBests" :key="i"><span class="combined-day">D{{ i + 1 }} {{ formatTime(ms) || '–' }}</span>{{ i < row.dayBests.length - 1 ? ' · ' : '' }}</template>
            </span>
            <span class="combined-sub combined-wide car-number">#{{ row.driver.carNumber }}</span>
          </span>
          <span class="combined-wide">{{ row.driver.className }}</span>
          <span v-for="(ms, i) in row.dayBests" :key="i" class="combined-wide combined-num mono">
            {{ formatTime(ms) || '–' }}
          </span>
          <span class="combined-time">
            <span v-if="row.timeMs && (row.rank || row.lastDay === days)" class="mono">{{ formatTime(row.timeMs) }}</span>
            <span v-if="row.rank > 1" class="muted mono combined-gap">
              {{ formatGap(row.gapMs) }} / {{ formatGap(row.gapPrevMs) || '0.000' }}
            </span>
            <span v-if="unplacedReason(row, view)" class="muted combined-gap">{{ unplacedReason(row, view) }}</span>
          </span>
        </component>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.combined {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}
.combined-row {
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
  text-decoration: none;
}
button.combined-row,
a.combined-row {
  cursor: pointer;
}
.combined-watched {
  border-color: var(--color-accent);
}
.combined-gone {
  border-style: dashed;
}
.combined-rank {
  min-width: 2ch;
  font-size: var(--font-size-3);
  font-weight: 700;
  text-align: center;
}
.combined-main {
  display: grid;
  flex: 1;
  min-width: 0;
}
.combined-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.combined-sub,
.combined-gap {
  font-size: var(--font-size-0);
}
.combined-time {
  display: grid;
  justify-items: end;
  text-align: end;
}
.combined-wide,
.combined-head {
  display: none;
}
.combined-box {
  container: combined / inline-size;
}
@container combined (min-width: 44rem) {
  .combined-head,
  .combined-row {
    display: grid;
    grid-template-columns: var(--combined-columns);
    gap: var(--space-3);
    align-items: center;
  }
  .combined-head {
    padding: 0 var(--space-3) var(--space-1);
    font-size: var(--font-size-0);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .combined-head > :last-child {
    text-align: end;
  }
  .combined {
    gap: var(--space-1);
  }
  .combined-wide {
    display: inline;
  }
  .combined-main .combined-wide {
    display: block;
  }
  .combined-narrow {
    display: none;
  }
}
.combined-day {
  white-space: nowrap;
}
.combined-num {
  text-align: end;
}
</style>
