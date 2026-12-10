<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Claim a club from the old live.axti.me (L11): as one of its old Admins, or with the cloud key
     from RM 2.3's settings. Its history comes along, hidden until an Admin shows it. -->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { claimClub, fetchMyClubs, startHandoff } from '../../api/clubs.js';
import FormField from '../../components/FormField.vue';
import KeyReveal from '../../components/KeyReveal.vue';
import PageHeader from '../../components/PageHeader.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';

const route = useRoute();
const auth = useAuthStore();
const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];
const form = reactive({ key: '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
const { busy, error, fields, run } = useForm();
/** @type {import('vue').Ref<import('../../api/clubs.js').MyClub | null>} */
const mine = ref(null);
/** @type {import('vue').Ref<{ club: import('../../api/clubs.js').MyClub, key: string } | null>} */
const done = ref(null);
const slug = computed(() => (typeof route.query.slug === 'string' ? route.query.slug : ''));

onMounted(async () => {
  if (!slug.value) return;
  const result = await run(fetchMyClubs);
  mine.value =
    result?.clubs.find((c) => c.slug === slug.value && c.unclaimed && c.role === 'admin') ?? null;
});

async function submit() {
  const body = mine.value
    ? { slug: mine.value.slug, timeZone: form.timeZone }
    : { key: form.key, timeZone: form.timeZone };
  const result = await run(() => claimClub(body));
  if (result) done.value = result;
}

const going = useForm();
async function goToClub() {
  const target = done.value?.club.slug;
  if (!target) return;
  const result = await going.run(() => startHandoff(target));
  if (result) window.location.assign(result.url);
}
</script>

<template>
  <section class="stack readable" data-testid="claim-club">
    <template v-if="done">
      <PageHeader :title="done.club.name" :description="done.club.url" />
      <p>
        Your club is live again, and you are its Admin. Laptops still set up with the old cloud key
        keep working with RM 2.3. RM 3 uses this new key:
      </p>
      <KeyReveal :secret="done.key" />
      <p>
        Its events and results from the old site are kept but hidden. Show them from your club's
        admin page when you're ready.
      </p>
      <p v-if="going.error.value" class="alert" role="alert">{{ going.error.value }}</p>
      <button class="btn btn-primary" type="button" :disabled="going.busy.value" @click="goToClub">
        Go to your club
      </button>
    </template>

    <template v-else>
      <PageHeader
        :title="mine ? `Claim ${mine.name}` : 'Claim a club from the old site'"
        description="Clubs that used the old live.axti.me are waiting here with their history."
      />
      <div v-if="auth.user && !auth.user.emailVerified" class="alert" role="status">
        Confirm your email address first: follow the link we sent you, or send a new one from
        <RouterLink to="/account">your account</RouterLink>.
      </div>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
      <form class="stack" novalidate @submit.prevent="submit">
        <p v-if="mine">You were one of its Admins on the old site.</p>
        <FormField
          v-else
          v-model="form.key"
          label="RM 2.3 cloud key"
          :error="fields.key"
          hint="In RM 2.3: Settings, Cloud."
          autocomplete="off"
          required
        />
        <div class="field" :class="{ 'field-invalid': fields.timeZone }">
          <label for="claim-tz">Time zone</label>
          <select id="claim-tz" v-model="form.timeZone">
            <option v-for="z in timeZones" :key="z" :value="z">{{ z }}</option>
          </select>
          <p v-if="fields.timeZone" class="field-note field-error">{{ fields.timeZone }}</p>
        </div>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy">
            {{ busy ? 'Claiming…' : 'Claim club' }}
          </button>
        </div>
      </form>
    </template>
  </section>
</template>
