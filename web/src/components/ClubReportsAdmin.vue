<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's posted results (L8): what RM 2.3's "upload results" posted before L37 (new ones
     aren't taken). Here Admins and Managers can delete one. -->
<script setup>
import { onMounted, ref } from 'vue';
import { deleteReport, fetchAdminReports } from '../api/clubAdmin.js';
import { useForm } from '../composables/useForm.js';

/** @type {import('vue').Ref<import('../api/clubAdmin.js').AdminReport[]>} */
const reports = ref([]);
const page = useForm();

async function load() {
  const result = await page.run(fetchAdminReports);
  if (result) reports.value = result.reports;
}
onMounted(load);

/** @param {import('../api/clubAdmin.js').AdminReport} r */
async function remove(r) {
  if (!window.confirm(`Delete the posted results for ${r.name}? Links to them stop working.`)) return;
  const ok = await page.run(async () => {
    await deleteReport(r.id);
    return true;
  });
  if (ok) await load();
}
</script>

<template>
  <section class="card stack" aria-labelledby="reports-admin-h" data-testid="club-reports-admin">
    <h2 id="reports-admin-h">Posted results</h2>
    <p class="muted">Results pages RM posted before RM Live switched to live links. New events don't add any here: use Share under Events for an event's link.</p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="!reports.length && !page.busy.value" class="muted">No posted results yet.</p>
    <ul v-else class="rows">
      <li v-for="r in reports" :key="r.id" class="row">
        <span>
          <RouterLink :to="`/results/${r.id}`"><strong>{{ r.name }}</strong></RouterLink>
          <span class="muted"> · {{ r.eventDate }}<template v-if="r.season"> · {{ r.season }}</template></span>
        </span>
        <button class="btn" type="button" :disabled="page.busy.value" @click="remove(r)">Delete</button>
      </li>
    </ul>
  </section>
</template>
