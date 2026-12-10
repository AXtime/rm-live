<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /admin is the club's admin on a club's address and site admin on the platform. -->
<script setup>
import { useSiteStore } from '../../stores/site.js';
import ClubAdminView from '../club/ClubAdminView.vue';
import ApprovalsView from './ApprovalsView.vue';
import OldBackupsView from './OldBackupsView.vue';

const site = useSiteStore();
</script>

<template>
  <ClubAdminView v-if="site.kind === 'club'" />
  <div v-else class="stack readable">
    <ApprovalsView />
    <OldBackupsView class="card" />
  </div>
</template>
