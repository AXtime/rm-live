<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- /admin is the club's admin on a club's address and site admin on the platform. -->
<script setup>
import { useSiteStore } from '../../stores/site.js';
import ClubAdminView from '../club/ClubAdminView.vue';
import ApprovalsView from './ApprovalsView.vue';
import CapturesView from './CapturesView.vue';
import OldBackupsView from './OldBackupsView.vue';
import SiteAnnouncementView from './SiteAnnouncementView.vue';
import SiteClubsView from './SiteClubsView.vue';
import SiteHistoryView from './SiteHistoryView.vue';
import SiteUsersView from './SiteUsersView.vue';

const site = useSiteStore();
</script>

<template>
  <ClubAdminView v-if="site.kind === 'club'" />
  <div v-else class="panels">
    <ApprovalsView class="panel-wide" />
    <SiteClubsView class="card panel-wide" />
    <SiteUsersView class="card panel-wide" />
    <OldBackupsView class="card" />
    <SiteAnnouncementView class="card" />
    <CapturesView class="card panel-wide" />
    <SiteHistoryView class="card panel-wide" />
  </div>
</template>
