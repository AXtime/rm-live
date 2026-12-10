<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /embed and /embed/e/<pathId> on a club's address. Without an event it shows the club's
     current one: today's if there is one, else its latest. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { listEvents } from '../../api/events.js';
import { clubToday } from '../../domain/clubDay.js';
import { useSiteStore } from '../../stores/site.js';
import EmbedEventView from './EmbedEventView.vue';

const route = useRoute();
const site = useSiteStore();
const chosen = ref('');
const status = ref('ready');
const pathId = computed(() =>
  route.params.pathId ? String(route.params.pathId) : chosen.value,
);

onMounted(async () => {
  if (route.params.pathId) return;
  status.value = 'loading';
  try {
    const { events } = await listEvents(20);
    const today = clubToday(site.club?.timeZone);
    chosen.value = (events.find((e) => e.date === today) ?? events[0])?.pathId ?? '';
    status.value = chosen.value ? 'ready' : 'none';
  } catch {
    status.value = 'error';
  }
});
</script>

<template>
  <p v-if="status === 'loading'" class="muted">Loading…</p>
  <p v-else-if="status === 'none'" class="muted">No results yet.</p>
  <p v-else-if="status === 'error'" class="muted">Results can't be loaded right now.</p>
  <EmbedEventView v-else-if="pathId" :key="pathId" :path-id="pathId" />
</template>
