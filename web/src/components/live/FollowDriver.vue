<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- "Notify me" for one driver (A1): a notification on this device for each of their runs as it
     finishes, when a run changes afterwards (more cones, a DNF), and for what the event announces
     to everyone or to the car's run group (L36). On iPhone and iPad it says how
     to get there: Apple allows notifications only for a site added to the Home Screen. -->
<script setup>
import { Bell, BellOff } from '@lucide/vue';
import { computed } from 'vue';

const props = defineProps({
  /** @type {import('vue').PropType<ReturnType<typeof import('../../composables/usePushFollows.js').usePushFollows>>} */
  push: { type: Object, required: true },
  car: { type: String, required: true },
});

const key = computed(() => props.car.trim().toUpperCase());
const following = computed(() => props.push.cars.value.has(key.value));
const busy = computed(() => props.push.busy.value === key.value);
</script>

<template>
  <div v-if="push.available.value && key" class="follow stack" data-testid="follow-driver">
    <template v-if="push.support.value === 'ready' || following">
      <button
        class="btn"
        :class="{ 'btn-primary': !following }"
        type="button"
        :disabled="busy"
        :aria-pressed="following"
        @click="push.toggle(car)"
      >
        <BellOff v-if="following" :size="18" aria-hidden="true" />
        <Bell v-else :size="18" aria-hidden="true" />
        {{ following ? 'Stop notifications' : 'Notify me of their runs' }}
      </button>
      <p class="muted small">
        {{
          following
            ? `This device gets a notification as each run of #${key} finishes, if one changes later, and for the event’s announcements.`
            : 'Each run’s time and class place on this device as it finishes, and what the event announces.'
        }}
      </p>
    </template>
    <p v-else-if="push.support.value === 'home-screen'" class="muted small">
      For notifications of this driver’s runs on iPhone or iPad, tap Share, then
      <strong>Add to Home Screen</strong>, and open RM Live from your Home Screen.
    </p>
    <p v-else-if="push.support.value === 'denied'" class="muted small">
      Notifications are blocked for this site. Allow them in your browser’s settings to follow
      drivers.
    </p>
    <p v-if="push.error.value" class="alert" role="alert">{{ push.error.value }}</p>
  </div>
</template>

<style scoped>
.follow {
  gap: var(--space-1);
  margin-block-start: var(--space-3);
}
.follow .btn {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.small {
  font-size: var(--font-size-1);
  margin: 0;
}
</style>
