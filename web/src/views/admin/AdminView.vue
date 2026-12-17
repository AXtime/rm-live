<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /admin is the club's admin on a club's address, and the site admin's Overview on the
     platform (L23); the site admin's other tabs have their own routes. -->
<script setup>
import { useSiteStore } from '../../stores/site.js';
import ClubAdminView from '../club/ClubAdminView.vue';
import SiteAdminArea from './SiteAdminArea.vue';

const site = useSiteStore();
</script>

<template>
  <ClubAdminView v-if="site.kind === 'club'" />
  <SiteAdminArea v-else section="overview" />
</template>
