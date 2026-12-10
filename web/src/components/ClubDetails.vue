<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's details (L8): Admins change them, Managers see them. Every change is in the
     club's history and emailed to its Admins. The web address is fixed. -->
<script setup>
import { onMounted, reactive, ref } from 'vue';
import { fetchDetails, saveDetails } from '../api/clubAdmin.js';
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
</script>

<template>
  <section class="card stack" aria-labelledby="details-h" data-testid="club-details">
    <h2 id="details-h">Club details</h2>
    <p class="muted">The club's address, {{ slug }}, stays the same. Every change is emailed to the club's Admins.</p>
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
