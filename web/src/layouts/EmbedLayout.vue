<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Embed pages, framed by a club's own website: no header or menus, only the results and a
     link to the full page. `?theme=light` or `?theme=dark` matches the club's site; without it
     the page follows the viewer's system setting. -->
<script setup>
import { onBeforeUnmount, watchEffect } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
const root = document.documentElement;
const saved = root.dataset.theme;
watchEffect(() => {
  const theme = route.query.theme;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
});
onBeforeUnmount(() => {
  if (saved) root.dataset.theme = saved;
  else delete root.dataset.theme;
});
</script>

<template>
  <main id="main" class="layout-embed">
    <slot />
  </main>
</template>

<style scoped>
.layout-embed {
  padding: var(--space-2);
}
</style>
