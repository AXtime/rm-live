<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The clubs the logged-in person helps run, on the platform's account page. -->
<script setup>
import { onMounted, ref } from 'vue';
import { fetchMyClubs, startHandoff } from '../api/clubs.js';
import { useForm } from '../composables/useForm.js';

/** @type {import('vue').Ref<import('../api/clubs.js').MyClub[] | null>} */
const clubs = ref(null);
const load = useForm();
const go = useForm();

onMounted(async () => {
  const result = await load.run(fetchMyClubs);
  if (result) clubs.value = result.clubs;
});

/** @param {string} slug */
async function manage(slug) {
  const result = await go.run(() => startHandoff(slug));
  if (result) window.location.assign(result.url);
}

const ROLE = { admin: 'Admin', manager: 'Manager', member: 'Member' };
</script>

<template>
  <section class="card stack" data-testid="my-clubs">
    <h2>Your clubs</h2>
    <p v-if="load.error.value || go.error.value" class="alert" role="alert">
      {{ load.error.value || go.error.value }}
    </p>
    <p v-if="clubs && clubs.length === 0" class="muted">You don't help run any club yet.</p>
    <ul v-if="clubs?.length" class="club-list">
      <li v-for="club in clubs" :key="club.id" class="club-row">
        <div>
          <strong>{{ club.name }}</strong>
          <span class="muted"> · {{ ROLE[club.role] }}</span>
          <span v-if="club.unclaimed" class="muted"> · from the old site, not claimed yet</span>
          <span v-else-if="club.status === 'pending'" class="muted"> · waiting for approval</span>
          <div class="muted">{{ club.url }}</div>
        </div>
        <RouterLink
          v-if="club.unclaimed && club.role === 'admin'"
          class="btn btn-primary"
          :to="{ path: '/clubs/claim', query: { slug: club.slug } }"
        >
          Claim
        </RouterLink>
        <button
          v-else-if="club.status === 'active'"
          class="btn"
          type="button"
          :disabled="go.busy.value"
          @click="manage(club.slug)"
        >
          Manage
        </button>
      </li>
    </ul>
    <p>
      <RouterLink class="btn btn-primary" to="/clubs/new">Register a club</RouterLink>
    </p>
    <p class="muted">
      Joining a club that is already here? Ask one of its Admins to invite you.
    </p>
    <p class="muted">
      Was your club on the old live.axti.me?
      <RouterLink to="/clubs/claim">Claim it with its RM 2.3 cloud key</RouterLink>.
    </p>
  </section>
</template>

<style scoped>
.club-list {
  display: grid;
  gap: var(--space-3);
  padding: 0;
  list-style: none;
}
.club-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: center;
  justify-content: space-between;
}
</style>
