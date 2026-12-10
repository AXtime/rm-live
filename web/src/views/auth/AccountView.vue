<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<script setup>
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { changePassword, resendVerification, updateMe } from '../../api/auth.js';
import FormField from '../../components/FormField.vue';
import MyClubs from '../../components/MyClubs.vue';
import PageHeader from '../../components/PageHeader.vue';
import { useForm } from '../../composables/useForm.js';
import { useAuthStore } from '../../stores/auth.js';
import { useSiteStore } from '../../stores/site.js';

const auth = useAuthStore();
const site = useSiteStore();
const router = useRouter();

const name = ref(auth.user?.name ?? '');
const nameForm = useForm();
const nameSaved = ref(false);
async function saveName() {
  nameSaved.value = false;
  const me = await nameForm.run(() => updateMe({ name: name.value }));
  if (me) {
    auth.set(me);
    nameSaved.value = true;
  }
}

const passwords = reactive({ currentPassword: '', newPassword: '' });
const passwordForm = useForm();
const passwordSaved = ref(false);
async function savePassword() {
  passwordSaved.value = false;
  const me = await passwordForm.run(() => changePassword(passwords));
  if (me) {
    passwords.currentPassword = '';
    passwords.newPassword = '';
    passwordSaved.value = true;
  }
}

const resend = useForm();
const resent = ref(false);
async function resendLink() {
  const done = await resend.run(async () => {
    await resendVerification();
    return true;
  });
  if (done) resent.value = true;
}

async function logout() {
  await auth.logout();
  router.replace('/');
}
</script>

<template>
  <section class="stack" data-testid="account">
    <PageHeader title="Your account" :description="auth.user?.email">
      <template #actions>
        <button class="btn" type="button" @click="logout">Log out</button>
      </template>
    </PageHeader>

    <div v-if="auth.user && !auth.user.emailVerified" class="alert" role="status">
      <p>Confirm your email address to register or manage a club. We sent you a link when you signed up.</p>
      <p v-if="resent">A new link is on its way.</p>
      <p v-if="resend.error.value">{{ resend.error.value }}</p>
      <button v-if="!resent" class="btn" type="button" :disabled="resend.busy.value" @click="resendLink">
        Send the link again
      </button>
    </div>

    <div class="panels">
      <MyClubs v-if="site.kind === 'platform' && auth.user?.emailVerified" class="panel-wide" />
      <p v-else-if="site.kind === 'club'" class="panel-wide">
        <RouterLink to="/admin">Manage {{ site.club?.name }}</RouterLink>
      </p>

      <form class="form card" novalidate @submit.prevent="saveName">
        <h2>Name</h2>
        <p v-if="nameForm.error.value" class="alert" role="alert">{{ nameForm.error.value }}</p>
        <FormField v-model="name" label="Your name" autocomplete="name" :error="nameForm.fields.value.name" required />
        <div class="form-actions">
          <span v-if="nameSaved" class="muted" role="status">Saved</span>
          <button class="btn btn-primary" type="submit" :disabled="nameForm.busy.value">Save</button>
        </div>
      </form>

      <form class="form card" novalidate @submit.prevent="savePassword">
        <h2>Password</h2>
        <p v-if="passwordForm.error.value" class="alert" role="alert">{{ passwordForm.error.value }}</p>
        <FormField
          v-model="passwords.currentPassword"
          label="Current password"
          type="password"
          autocomplete="current-password"
          :error="passwordForm.fields.value.currentPassword"
          required
        />
        <FormField
          v-model="passwords.newPassword"
          label="New password"
          type="password"
          autocomplete="new-password"
          hint="At least 10 characters. Other devices are logged out."
          :error="passwordForm.fields.value.newPassword"
          required
        />
        <div class="form-actions">
          <span v-if="passwordSaved" class="muted" role="status">Password changed</span>
          <button class="btn btn-primary" type="submit" :disabled="passwordForm.busy.value">
            Change password
          </button>
        </div>
      </form>
    </div>
  </section>
</template>
