<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The site admin area on live.axti.me (L23): a tab per kind of work, each with its own
     address so emails and bookmarks can point straight at it. -->
<script setup>
import { computed } from 'vue';
import PageHeader from '../../components/PageHeader.vue';
import ApprovalsView from './ApprovalsView.vue';
import CapturesView from './CapturesView.vue';
import OldBackupsView from './OldBackupsView.vue';
import SiteAccountView from './SiteAccountView.vue';
import SiteAnnouncementView from './SiteAnnouncementView.vue';
import SiteClubsView from './SiteClubsView.vue';
import SiteClubView from './SiteClubView.vue';
import SiteDuplicatesView from './SiteDuplicatesView.vue';
import SiteHistoryView from './SiteHistoryView.vue';
import SiteMailView from './SiteMailView.vue';
import SiteOverviewView from './SiteOverviewView.vue';
import SiteStorageView from './SiteStorageView.vue';
import SiteUsersView from './SiteUsersView.vue';

const props = defineProps({
  section: {
    type: String,
    default: 'overview',
    validator: (/** @type {string} */ s) =>
      ['overview', 'clubs', 'accounts', 'storage', 'mail', 'history'].includes(s),
  },
  /** One account's page under Accounts (L24). */
  accountId: { type: Number, default: null },
  /** One club's page under Clubs (L25). */
  clubSlug: { type: String, default: null },
});

const TABS = [
  { section: 'overview', label: 'Overview', to: '/admin' },
  { section: 'clubs', label: 'Clubs', to: '/admin/clubs' },
  { section: 'accounts', label: 'Accounts', to: '/admin/accounts' },
  { section: 'storage', label: 'Storage', to: '/admin/storage' },
  { section: 'mail', label: 'Mail', to: '/admin/mail' },
  { section: 'history', label: 'History', to: '/admin/history' },
];
const current = computed(() => TABS.find((t) => t.section === props.section) ?? TABS[0]);
</script>

<template>
  <div class="stack" data-testid="site-admin">
    <PageHeader title="Site admin" />
    <nav class="admin-tabs" aria-label="Site admin">
      <RouterLink
        v-for="t in TABS"
        :key="t.section"
        :to="t.to"
        class="btn"
        :class="{ 'btn-primary': t.section === current.section }"
        :aria-current="t.section === current.section ? 'page' : undefined"
      >
        {{ t.label }}
      </RouterLink>
    </nav>

    <SiteOverviewView v-if="current.section === 'overview'" />
    <SiteClubView
      v-else-if="current.section === 'clubs' && props.clubSlug"
      :key="props.clubSlug"
      :slug="props.clubSlug"
    />
    <div v-else-if="current.section === 'clubs'" class="panels">
      <ApprovalsView class="panel-wide" />
      <SiteDuplicatesView class="card panel-wide" />
      <SiteClubsView class="card panel-wide" />
    </div>
    <SiteAccountView
      v-else-if="current.section === 'accounts' && props.accountId"
      :key="props.accountId"
      :account-id="props.accountId"
    />
    <SiteUsersView v-else-if="current.section === 'accounts'" class="card" />
    <div v-else-if="current.section === 'storage'" class="panels">
      <SiteStorageView class="card panel-wide" />
      <OldBackupsView class="card panel-wide" />
      <CapturesView class="card panel-wide" />
    </div>
    <div v-else-if="current.section === 'mail'" class="panels">
      <SiteMailView class="card panel-wide" />
      <SiteAnnouncementView class="card readable" />
    </div>
    <SiteHistoryView v-else-if="current.section === 'history'" class="card" />
  </div>
</template>

<style scoped>
.admin-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
