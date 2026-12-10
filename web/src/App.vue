<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AdminLayout from './layouts/AdminLayout.vue';
import EmbedLayout from './layouts/EmbedLayout.vue';
import PublicLayout from './layouts/PublicLayout.vue';

const layouts = { public: PublicLayout, admin: AdminLayout, embed: EmbedLayout };
const route = useRoute();
const layout = computed(() => layouts[route.meta.layout] ?? PublicLayout);
</script>

<template>
  <component :is="layout">
    <RouterView />
  </component>
</template>
