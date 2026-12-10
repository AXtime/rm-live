<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /e/<pathId>: a fresh live view for each event, so moving from one event to another never
     keeps the first one's results, socket or watch list. -->
<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import LiveEventView from './LiveEventView.vue';

const route = useRoute();
const pathId = computed(() => String(route.params.pathId));
</script>

<template>
  <LiveEventView :key="pathId" :path-id="pathId" />
</template>
