<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { AXTIME_DOCS_URL, AXTIME_HOME_URL } from '../axtimeLinks.js';
import { useAuthStore } from '../stores/auth.js';
import { useSiteStore } from '../stores/site.js';
import ThemeMenu from './ThemeMenu.vue';

const site = useSiteStore();
const auth = useAuthStore();
const route = useRoute();
// Logging in from the Connect page (or a page that already carries one) keeps the way back.
const loginTo = computed(() => {
  const next =
    route.name === 'link-rm'
      ? `/link/${encodeURIComponent(String(route.params.code ?? ''))}`
      : typeof route.query.next === 'string'
        ? route.query.next
        : '';
  return next ? { path: '/login', query: { next } } : '/login';
});
</script>

<template>
  <header class="app-header">
    <div class="app-header-start">
      <RouterLink to="/" class="app-header-brand" aria-label="Home">
        <img class="app-header-logo" :class="{ 'has-club': site.club }" src="/axtime-logo.png" alt="" />
        <img class="app-header-mark" :class="{ 'has-club': site.club }" src="/icon-192.png" alt="" />
        <span class="app-header-product" :class="{ 'has-club': site.club }">Live</span>
      </RouterLink>
      <RouterLink v-if="site.club" to="/" class="app-header-club" data-testid="header-club">
        {{ site.club.name }}
      </RouterLink>
    </div>
    <div class="app-header-end">
      <!-- The other AXti.me sites. Phones get them in the footer instead, to keep the header to
           one line. -->
      <nav class="app-header-sites" aria-label="AXti.me">
        <a :href="AXTIME_HOME_URL" class="btn btn-link" data-testid="header-axtime">About RM</a>
        <a :href="AXTIME_DOCS_URL" class="btn btn-link" data-testid="header-docs">Docs</a>
      </nav>
      <slot />
      <RouterLink v-if="auth.loggedIn" to="/account" class="btn btn-link app-header-account" data-testid="header-account">
        {{ auth.user?.name || 'Account' }}
      </RouterLink>
      <RouterLink v-else :to="loginTo" class="btn btn-link" data-testid="header-login">Log in</RouterLink>
      <ThemeMenu />
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: 3.5rem;
  padding: var(--space-1) var(--space-4);
  padding-top: max(var(--space-1), env(safe-area-inset-top));
  background: var(--color-surface);
  border-bottom: var(--border-width) solid var(--color-border);
}
.app-header-start {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}
.app-header-brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 700;
  color: var(--color-text);
  text-decoration: none;
  flex-shrink: 0;
}
.app-header-logo {
  display: block;
  height: 1.25rem;
  width: auto;
}
.app-header-mark {
  display: none;
  height: 1.75rem;
  width: auto;
}
.app-header-club {
  overflow: hidden;
  font-weight: 600;
  color: var(--color-text);
  text-decoration: none;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.app-header-end {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}
/* A long account name is cut short so it never pushes the links over the logo. */
.app-header-account {
  display: inline-block;
  max-width: 14rem;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.app-header-sites {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-inline-end: var(--space-2);
}
/* Small tablets and phones (and a club's long name) keep the header to one line. */
@media (max-width: 48rem) {
  .app-header-sites {
    display: none;
  }
}
/* Phones: the club name matters more than the product name. */
@media (max-width: 40rem) {
  .app-header {
    padding-inline: var(--space-3);
  }
  .app-header-product.has-club,
  .app-header-logo.has-club {
    display: none;
  }
  .app-header-mark.has-club {
    display: block;
  }
}
@media print {
  .app-header {
    display: none;
  }
}
</style>
