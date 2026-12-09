<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The event's top times and fun awards (LV-13), from RM's stats. -->
<script setup>
import { computed } from 'vue';
import { driverName, formatTime } from '../../domain/results.js';

const props = defineProps({
  /** @type {import('vue').PropType<Record<string, { participantId: number | string | null, ms?: number, count?: number }> | null>} */
  stats: { type: Object, default: null },
  /** @type {import('vue').PropType<Map<number, import('../../domain/results.js').Participant>>} */
  drivers: { type: Map, required: true },
});
defineEmits(['select']);

const CATEGORIES = [
  ['ttod', 'Top time of the day'],
  ['pax', 'Top PAX'],
  ['mens', 'Top man'],
  ['womens', 'Top woman'],
  ['fun', 'Top FUN'],
  ['coneKiller', 'Cone killer'],
  ['mostReruns', 'Got practice'],
  ['mostDnfs', 'Lost in the woods'],
];

const rows = computed(() =>
  CATEGORIES.flatMap(([key, label]) => {
    const entry = props.stats?.[key];
    const driver = entry?.participantId != null ? props.drivers.get(Number(entry.participantId)) : null;
    if (!entry || !driver) return [];
    const value = entry.ms !== undefined ? formatTime(entry.ms) : String(entry.count ?? '');
    return [{ key, label, driver, value }];
  }),
);
</script>

<template>
  <section v-if="rows.length" class="card stack" aria-labelledby="top-times">
    <h2 id="top-times">Top times</h2>
    <dl class="top-times">
      <template v-for="row in rows" :key="row.key">
        <dt>{{ row.label }}</dt>
        <dd>
          <button class="btn-link" type="button" @click="$emit('select', row.driver.id)">
            {{ driverName(row.driver) }}
          </button>
          <span class="mono">{{ row.value }}</span>
        </dd>
      </template>
    </dl>
  </section>
</template>

<style scoped>
.top-times {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--space-1) var(--space-3);
  margin: 0;
}
.top-times dd {
  display: flex;
  gap: var(--space-2);
  justify-content: space-between;
  margin: 0;
}
</style>
