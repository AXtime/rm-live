<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Every page links to the source of the version it runs. RM Live is AGPL-3.0, which asks
     anyone running it for others to offer its source (section 13). -->
<script setup>
import { computed } from 'vue';
import { AXTIME_DOCS_URL, AXTIME_HOME_URL, RM_DOWNLOAD_URL, RM_SOURCE_URL } from '../axtimeLinks.js';
import { publishedCommit } from '../domain/publishedCommit.js';
import { useSiteStore } from '../stores/site.js';

/** Used when the server couldn't say (for example on an unknown club's address). */
const FALLBACK_SOURCE = 'https://github.com/AXtime/rm-live';

const site = useSiteStore();
const sourceUrl = computed(() => site.source?.url ?? FALLBACK_SOURCE);
const commit = computed(() => publishedCommit(site.source));
</script>

<template>
  <footer class="app-footer">
    <nav class="app-footer-row" aria-label="AXti.me sites">
      <a :href="AXTIME_HOME_URL" data-testid="footer-axtime">AXti.me</a>
      <span aria-hidden="true">·</span>
      <a :href="AXTIME_DOCS_URL" data-testid="footer-docs">Docs</a>
      <span aria-hidden="true">·</span>
      <a :href="RM_DOWNLOAD_URL" rel="noopener" data-testid="footer-download">Download RM</a>
      <span aria-hidden="true">·</span>
      <a :href="RM_SOURCE_URL" rel="noopener" data-testid="footer-rm-source">RM on GitHub</a>
    </nav>
    <div class="app-footer-row">
      <a
        v-if="commit"
        :href="commit.commitUrl"
        rel="noopener"
        title="The commit this site runs"
        data-testid="footer-version"
      >RM Live {{ site.source?.version }}</a>
      <span v-else>{{ site.source ? `RM Live ${site.source.version}` : 'RM Live' }}</span>
      <span aria-hidden="true">·</span>
      <a :href="sourceUrl" rel="noopener" data-testid="source-link">Source code</a>
      <span class="muted">(AGPL-3.0)</span>
      <span aria-hidden="true">·</span>
      <RouterLink to="/privacy">Privacy</RouterLink>
    </div>
  </footer>
</template>

<style scoped>
.app-footer {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-4);
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
}
.app-footer-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  justify-content: center;
}
@media print {
  .app-footer {
    display: none;
  }
}
</style>
