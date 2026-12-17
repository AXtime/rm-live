<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's details (L8): Admins change them, Managers see them. Every change is in the
     club's history and emailed to its Admins. Admins can also move the club to a new web
     address (L25); the old one keeps sending people to the new one. -->
<script setup>
import { onMounted, reactive, ref } from 'vue';
import { changeAddress, fetchDetails, saveDetails } from '../api/clubAdmin.js';
import { useForm } from '../composables/useForm.js';
import { useSiteStore } from '../stores/site.js';
import FormField from './FormField.vue';

const props = defineProps({ isAdmin: { type: Boolean, default: false } });
const emit = defineEmits(['changed']);

const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];
const site = useSiteStore();
const form = reactive({ name: '', shortName: '', website: '', nationalBody: '', timeZone: 'UTC' });
const slug = ref('');
const page = useForm();
const saved = ref(false);
const moving = ref(false);
const newSlug = ref('');
const move = useForm();

/** @param {import('../api/clubAdmin.js').ClubDetails} c */
function fill(c) {
  slug.value = c.slug;
  Object.assign(form, {
    name: c.name,
    shortName: c.shortName,
    website: c.website ?? '',
    nationalBody: c.nationalBody ?? '',
    timeZone: c.timeZone,
  });
}

onMounted(async () => {
  const result = await page.run(fetchDetails);
  if (result) fill(result.club);
});

async function save() {
  saved.value = false;
  const result = await page.run(() => saveDetails({ ...form }));
  if (!result) return;
  fill(result.club);
  saved.value = true;
  await site.load();
  emit('changed');
}

async function changeSlug() {
  if (!window.confirm(`Move the club to ${newSlug.value.trim().toLowerCase()}? You'll sign in again there.`)) return;
  const result = await move.run(() => changeAddress(newSlug.value));
  // Sessions belong to one address, so the page opens on the new one and asks to sign in.
  if (result) window.location.assign(result.url);
}
</script>

<template>
  <section class="card stack" aria-labelledby="details-h" data-testid="club-details">
    <h2 id="details-h">Club details</h2>
    <p class="muted">Every change is emailed to the club's Admins.</p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <form class="stack" novalidate @submit.prevent="save">
      <fieldset class="stack" :disabled="!props.isAdmin || page.busy.value">
        <FormField v-model="form.name" label="Club name" :error="page.fields.value.name" required />
        <FormField v-model="form.shortName" label="Short name" :error="page.fields.value.shortName" required />
        <FormField v-model="form.website" label="Club website (optional)" type="url" :error="page.fields.value.website" />
        <FormField v-model="form.nationalBody" label="Sanctioning body (optional)" :error="page.fields.value.nationalBody" />
        <div class="field" :class="{ 'field-invalid': page.fields.value.timeZone }">
          <label for="details-tz">Time zone</label>
          <select id="details-tz" v-model="form.timeZone">
            <option v-for="tz in timeZones" :key="tz" :value="tz">{{ tz.replaceAll('_', ' ') }}</option>
          </select>
          <p v-if="page.fields.value.timeZone" class="field-error">{{ page.fields.value.timeZone }}</p>
        </div>
      </fieldset>
      <p v-if="saved" class="muted" role="status">Saved.</p>
      <div v-if="props.isAdmin" class="form-actions">
        <button class="btn btn-primary" type="submit" :disabled="page.busy.value">Save details</button>
      </div>
    </form>

    <h3>Web address</h3>
    <p>
      <strong>{{ slug }}</strong>
      <span class="muted">
        · RM keeps working if it changes, and the old address sends people to the new one.</span>
    </p>
    <p v-if="move.error.value" class="alert" role="alert">{{ move.error.value }}</p>
    <div v-if="props.isAdmin && !moving" class="form-actions">
      <button class="btn" type="button" @click="moving = true">Change web address</button>
    </div>
    <form v-if="props.isAdmin && moving" class="stack" @submit.prevent="changeSlug">
      <FormField
        v-model="newSlug"
        label="New address"
        hint="3 to 30 letters, digits and single hyphens"
        autocomplete="off"
        :error="move.fields.value.slug"
        required
      />
      <div class="form-actions">
        <button class="btn btn-primary" type="submit" :disabled="move.busy.value">Move the club</button>
        <button class="btn" type="button" @click="moving = false">Cancel</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.field {
  display: grid;
  gap: var(--space-1);
}
.field label {
  font-weight: 600;
}
</style>
