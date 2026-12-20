<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Driver info (LV-16): car, places and every run with its penalty, improvement and the places
     after it. -->
<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import {
  carText,
  coneDetail,
  driverName,
  formatGap,
  formatTime,
  penaltyText,
  runsOf,
} from '../../domain/results.js';
import FollowDriver from './FollowDriver.vue';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/results.js').Participant | null>} */
  driver: { type: Object, default: null },
  /** @type {import('vue').PropType<import('../../domain/results.js').Run[]>} */
  runs: { type: Array, required: true },
  watched: { type: Boolean, default: false },
  /** Notifications for followed drivers (A1); null hides the Notify me button. */
  /** @type {import('vue').PropType<ReturnType<typeof import('../../composables/usePushFollows.js').usePushFollows> | null>} */
  push: { type: Object, default: null },
  /** The entry's car photo from RM (L19), if any. */
  /** @type {import('vue').PropType<import('../../api/events.js').EventPhoto | null>} */
  carPhoto: { type: Object, default: null },
  /** How many of the event's photos this car is in. */
  photoCount: { type: Number, default: 0 },
  /** Whether runs know the places after them (an old posted sheet doesn't). */
  runPlaces: { type: Boolean, default: true },
});
const emit = defineEmits(['close', 'toggle-watch', 'scroll-to', 'photos']);

/** @type {import('vue').Ref<HTMLDialogElement | null>} */
const dialog = ref(null);
const driverRuns = computed(() => (props.driver ? runsOf(props.runs, props.driver.id) : []));

watch(
  () => props.driver,
  (driver) => {
    if (driver && !dialog.value?.open) dialog.value?.showModal();
    if (!driver && dialog.value?.open) dialog.value.close();
  },
);
// A driver can be open from the start, from a shared link.
onMounted(() => {
  if (props.driver) dialog.value?.showModal();
});
</script>

<template>
  <dialog ref="dialog" class="driver-dialog card" aria-labelledby="driver-name" @close="emit('close')">
    <template v-if="driver">
      <header class="stack">
        <img
          v-if="carPhoto"
          class="car-photo"
          :src="carPhoto.thumbUrl"
          :alt="`Car #${driver.carNumber}`"
          data-testid="driver-car-photo"
        />
        <h2 id="driver-name">{{ driverName(driver) }}</h2>
        <p class="muted">
          <span class="car-number">#{{ driver.carNumber }}</span> · {{ driver.className }}<template v-if="carText(driver)"> · {{ carText(driver) }}</template>
        </p>
        <p>
          Overall <strong>{{ driver.rankOverall || '–' }}</strong> · Class
          <strong>{{ driver.rankClass || '–' }}</strong> · PAX <strong>{{ driver.rankPax || '–' }}</strong>
        </p>
        <p v-if="'combinedMs' in driver" data-testid="driver-combined">
          Combined <span class="mono">{{ formatTime(driver.combinedMs) || '–' }}</span> ·
          Overall <strong>{{ driver.rankCombinedOverall || '–' }}</strong> · Class
          <strong>{{ driver.rankCombinedClass || '–' }}</strong> · PAX
          <strong>{{ driver.rankCombinedPax || '–' }}</strong>
        </p>
      </header>
      <table v-if="driverRuns.length" class="runs">
        <thead>
          <tr>
            <th scope="col">Run</th>
            <th scope="col" title="Raw time, before penalties">Time</th>
            <th scope="col">Penalty</th>
            <th scope="col">Better by</th>
            <th v-if="runPlaces" scope="col" title="Overall, class and PAX place after this run">Places</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="run in driverRuns" :key="run.id" :class="{ improved: run.timeOffBestMs > 0 }">
            <td>{{ run.driverRunNumber || run.runNumber }}</td>
            <td class="mono">{{ formatTime(run.rawMs) || '–' }}</td>
            <td>{{ [run.penalty ? penaltyText(run) : '', coneDetail(run)].filter(Boolean).join(' · ') }}</td>
            <td class="mono">{{ formatGap(run.timeOffBestMs) }}</td>
            <td v-if="runPlaces">{{ run.rankOverall || '–' }}-{{ run.rankClass || '–' }}-{{ run.rankPax || '–' }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">No runs yet.</p>
      <FollowDriver v-if="push" :push="push" :car="driver.carNumber" />
      <div class="form-actions">
        <button class="btn" type="button" @click="emit('toggle-watch', driver.id)">
          {{ watched ? 'Remove from watch list' : 'Add to watch list' }}
        </button>
        <button class="btn" type="button" @click="emit('scroll-to', driver.id)">Show in standings</button>
        <button
          v-if="photoCount"
          class="btn"
          type="button"
          data-testid="driver-photos"
          @click="emit('photos', driver.id)"
        >
          Photos of this car ({{ photoCount }})
        </button>
        <button class="btn btn-primary" type="button" @click="dialog?.close()">Close</button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.driver-dialog {
  margin: auto;
  width: min(40rem, 100% - var(--space-5));
  max-height: 90dvh;
  overflow: auto;
}
.driver-dialog::backdrop {
  background: var(--color-backdrop);
}
.runs {
  width: 100%;
  border-collapse: collapse;
}
.runs th,
.runs td {
  padding: var(--space-1) var(--space-2);
  border-bottom: var(--border-width) solid var(--color-border-subtle);
  text-align: start;
}
.improved {
  background: var(--color-accent-soft);
}
.car-photo {
  width: 100%;
  max-width: 16rem;
  height: auto;
  border-radius: var(--radius-1);
}
</style>
