<!-- SPDX-License-Identifier: GPL-3.0-only -->
<!-- Club and site admin pages. Their navigation comes with chunks L8 and L9. -->
<script setup>
import AppHeader from '../components/AppHeader.vue';
import SkipLink from '../components/SkipLink.vue';
</script>

<template>
  <div class="layout layout-admin">
    <SkipLink />
    <AppHeader />
    <main id="main" class="layout-main" tabindex="-1">
      <slot />
    </main>
  </div>
</template>
