<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's cloud backups (CA-03): what RM 3 and RM 2.3 laptops saved, newest first, for
     Admins and Managers to download or delete. Restoring happens in RM itself. -->
<script setup>
import { onMounted, ref } from 'vue';
import { backupFileUrl, deleteBackup, listBackups } from '../api/backups.js';
import { useForm } from '../composables/useForm.js';

/** @type {import('vue').Ref<import('../api/backups.js').BackupItem[]>} */
const items = ref([]);
const usage = ref({ count: 0, bytes: 0 });
const page = useForm();

async function load() {
  await page.run(async () => {
    const result = await listBackups();
    items.value = result.items;
    usage.value = result.usage;
  });
}
onMounted(load);

/** @param {import('../api/backups.js').BackupItem} b */
async function remove(b) {
  if (!window.confirm(`Delete the backup "${b.label || b.fileName}"? It can't be brought back.`)) {
    return;
  }
  await page.run(() => deleteBackup(b.id));
  if (!page.error.value) await load();
}

/** @param {number} bytes */
const size = (bytes) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 ** 2
      ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString();
</script>

<template>
  <section class="card stack" aria-labelledby="backups-h" data-testid="club-backups">
    <h2 id="backups-h">Cloud backups</h2>
    <p class="muted">
      Backups RM saves to the cloud. Restore one from RM's own restore screen; here you can download
      or delete them.
      <template v-if="usage.count">{{ usage.count }} backups, {{ size(usage.bytes) }} in all.</template>
    </p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="!items.length && !page.busy.value" class="muted">No backups yet.</p>
    <ul v-else class="rows">
      <li v-for="b in items" :key="b.id" class="row">
        <span>
          <strong>{{ b.label || b.fileName }}</strong>
          <span class="muted">
            · {{ when(b.createdAt) }} · {{ size(b.size) }} · {{ b.format === 'rm2' ? 'RM 2.3' : 'RM 3' }}
          </span>
        </span>
        <span class="row-actions">
          <a class="btn" :href="backupFileUrl(b.id)" :download="b.fileName">Download</a>
          <button class="btn" type="button" :disabled="page.busy.value" @click="remove(b)">Delete</button>
        </span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.row-actions {
  display: flex;
  gap: var(--space-2);
}
</style>
