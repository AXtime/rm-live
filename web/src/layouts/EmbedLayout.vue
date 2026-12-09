<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Embed pages, framed by a club's own website: no header or menus, only the results and a
     link to the full page. `?theme=light` or `?theme=dark` matches the club's site; without it
     the page follows the viewer's system setting. -->
<script setup>
import { watchEffect } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
watchEffect(() => {
  const theme = route.query.theme;
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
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
