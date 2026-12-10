<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Every account (L9, AD-13, AD-14): disable or enable one, make or unmake a site admin. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import { changeUser, fetchSiteUsers } from '../../api/siteAdmin.js';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';

const auth = useAuthStore();
/** @type {import('vue').Ref<import('../../api/siteAdmin.js').SiteUser[]>} */
const users = ref([]);
const page = useForm();
const filter = ref('');

const shown = computed(() => {
  const f = filter.value.trim().toLowerCase();
  return f ? users.value.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(f)) : users.value;
});

async function load() {
  const result = await page.run(fetchSiteUsers);
  if (result) users.value = result.users;
}
onMounted(load);

/** @param {number | null} ms */
const when = (ms) => (ms ? new Date(ms).toLocaleDateString() : 'never');

/** @param {import('../../api/siteAdmin.js').SiteUser} u @param {{ disabled?: boolean, siteAdmin?: boolean }} change */
async function change(u, change) {
  if (change.disabled && !window.confirm(`Disable ${u.name}'s account? They are logged out everywhere.`)) return;
  if (change.siteAdmin && !window.confirm(`Make ${u.name} a site admin? They can change every club and account.`)) return;
  if (await page.run(() => changeUser(u.id, change))) await load();
}
</script>

<template>
  <section class="stack" aria-labelledby="site-users-h" data-testid="site-users">
    <h2 id="site-users-h">Accounts</h2>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <div class="field">
      <label for="user-filter">Find an account</label>
      <input id="user-filter" v-model="filter" type="search" autocomplete="off" />
    </div>
    <ul class="rows">
      <li v-for="u in shown" :key="u.id" class="row">
        <span>
          <strong>{{ u.name }}</strong> <span class="muted">{{ u.email }}</span>
          <template v-if="u.isSiteAdmin"> · site admin</template>
          <template v-if="u.disabled"> · <strong>disabled</strong></template>
          <template v-if="!u.emailVerifiedAt"> · not verified</template>
          <br />
          <span class="muted">
            Last login {{ when(u.lastLoginAt) }}<template v-if="u.clubs.length"> ·
              {{ u.clubs.map((c) => `${c.slug} (${c.role})`).join(', ') }}</template>
          </span>
        </span>
        <span v-if="u.id !== auth.user?.id" class="row-actions">
          <button class="btn" type="button" :disabled="page.busy.value" @click="change(u, { disabled: !u.disabled })">
            {{ u.disabled ? 'Enable' : 'Disable' }}
          </button>
          <button class="btn" type="button" :disabled="page.busy.value" @click="change(u, { siteAdmin: !u.isSiteAdmin })">
            {{ u.isSiteAdmin ? 'Not site admin' : 'Make site admin' }}
          </button>
        </span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
