<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Results and club pages: minimal chrome. -->
<script setup>
import AppFooter from '../components/AppFooter.vue';
import AppHeader from '../components/AppHeader.vue';
import SkipLink from '../components/SkipLink.vue';
</script>

<template>
  <div class="layout layout-public">
    <SkipLink />
    <AppHeader />
    <main id="main" class="layout-main" tabindex="-1">
      <slot />
    </main>
    <AppFooter />
  </div>
</template>
