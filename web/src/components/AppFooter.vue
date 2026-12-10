<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Every page links to the source of the version it runs. RM Live is AGPL-3.0, which asks
     anyone running it for others to offer its source (section 13). -->
<script setup>
import { computed } from 'vue';
import { useSiteStore } from '../stores/site.js';

/** Used when the server couldn't say (for example on an unknown club's address). */
const FALLBACK_SOURCE = 'https://github.com/axtime-old/rm-live';

const site = useSiteStore();
const sourceUrl = computed(() => site.source?.url ?? FALLBACK_SOURCE);
</script>

<template>
  <footer class="app-footer">
    <span>RM Live<template v-if="site.source"> {{ site.source.version }}</template></span>
    <span aria-hidden="true">·</span>
    <a :href="sourceUrl" rel="noopener" data-testid="source-link">Source code</a>
    <span class="muted">(AGPL-3.0)</span>
    <span aria-hidden="true">·</span>
    <RouterLink to="/privacy">Privacy</RouterLink>
  </footer>
</template>

<style scoped>
.app-footer {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  justify-content: center;
  padding: var(--space-4);
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
}
@media print {
  .app-footer {
    display: none;
  }
}
</style>
