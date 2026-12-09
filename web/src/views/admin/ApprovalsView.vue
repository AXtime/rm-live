<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The site admin's queue of clubs waiting for approval. The rest of site admin is L9. -->
<script setup>
import { onMounted, ref } from 'vue';
import { decideApproval, fetchApprovals } from '../../api/clubs.js';
import PageHeader from '../../components/PageHeader.vue';
import { useForm } from '../../composables/useForm.js';

/** @type {import('vue').Ref<any[] | null>} */
const approvals = ref(null);
const page = useForm();

async function load() {
  const result = await page.run(fetchApprovals);
  if (result) approvals.value = result.approvals;
}
onMounted(load);

/** @param {number} id @param {'approved' | 'rejected'} decision */
async function decide(id, decision) {
  if (decision === 'rejected' && !window.confirm('Reject this club? It is deleted and its address freed.')) {
    return;
  }
  if (await page.run(async () => {
      await decideApproval(id, decision);
      return true;
    })) await load();
}
</script>

<template>
  <section class="stack readable" data-testid="approvals">
    <PageHeader title="Clubs waiting for approval" />
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="approvals && approvals.length === 0" class="muted">Nothing is waiting.</p>
    <article v-for="a in approvals ?? []" :key="a.id" class="card stack">
      <h2>{{ a.clubName }} <span class="muted">({{ a.clubSlug }})</span></h2>
      <p>
        {{ a.reason }}<template v-if="a.matchedClubName">: looks like {{ a.matchedClubName }}</template>
      </p>
      <p class="muted">Registered by {{ a.requestedBy ?? 'a deleted account' }} on {{ new Date(a.createdAt).toLocaleString() }}</p>
      <div class="form-actions">
        <button class="btn btn-primary" type="button" :disabled="page.busy.value" @click="decide(a.id, 'approved')">Approve</button>
        <button class="btn" type="button" :disabled="page.busy.value" @click="decide(a.id, 'rejected')">Reject</button>
      </div>
    </article>
  </section>
</template>
