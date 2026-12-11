<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The clubs the logged-in person helps run, on the platform's account page. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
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

/** Clubs from the old site this person can bring back. */
const waiting = computed(() => clubs.value?.filter((c) => c.unclaimed && c.role === 'admin') ?? []);

const ROLE = { admin: 'Admin', manager: 'Manager', member: 'Member' };
</script>

<template>
  <section class="card stack" data-testid="my-clubs">
    <h2>Your clubs</h2>
    <div v-if="waiting.length" class="waiting" data-testid="clubs-waiting">
      <p>
        <strong>{{ waiting.map((c) => c.name).join(', ') }}</strong>
        {{ waiting.length === 1 ? 'is' : 'are' }} waiting for you from the old live.axti.me, with
        {{ waiting.length === 1 ? 'its' : 'their' }} events, results and backups. A few short steps
        bring {{ waiting.length === 1 ? 'it' : 'them' }} back.
      </p>
      <RouterLink class="btn btn-primary" :to="{ path: '/claim', query: { slug: waiting[0].slug } }">
        Bring {{ waiting.length === 1 ? 'it' : 'them' }} back
      </RouterLink>
    </div>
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
          :to="{ path: '/claim', query: { slug: club.slug } }"
        >
          Bring it back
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
      <RouterLink to="/claim?with=key">Claim it with its RM 2.3 cloud key</RouterLink>.
    </p>
  </section>
</template>

<style scoped>
.waiting {
  display: grid;
  gap: var(--space-3);
  justify-items: start;
  padding: var(--space-4);
  border-radius: var(--radius-2);
  border-left: var(--space-1) solid var(--color-accent);
  background: var(--color-accent-soft);
}
.waiting p {
  margin: 0;
}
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
