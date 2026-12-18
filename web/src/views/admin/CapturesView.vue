<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Timer captures (L33): what clubs sent from RM's timer test with "Send to AXti.me". Private:
     only site admins see them, and nothing here publishes them. A developer downloads one to
     study a timer, and picks by hand the few that become test fixtures, with names taken out.
     Each comes from an RM paired with a club; a club can be stopped from sending more. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import {
  captureFileUrl,
  deleteCapture,
  listCaptures,
  setCaptureBlock,
} from '../../api/captures.js';
import { useForm } from '../../composables/useForm.js';

/** @type {import('vue').Ref<import('../../api/captures.js').CaptureItem[] | null>} */
const items = ref(null);
/** @type {import('vue').Ref<import('../../api/captures.js').CaptureBlock[]>} */
const blocked = ref([]);
const usage = ref({ count: 0, bytes: 0 });
const limits = ref({ count: 0, bytes: 0 });
const page = useForm();
const filter = ref('');

async function load() {
  const result = await page.run(listCaptures);
  if (!result) return;
  items.value = result.items;
  blocked.value = result.blocked;
  usage.value = result.usage;
  limits.value = result.limits;
}
onMounted(load);

const shown = computed(() => {
  const q = filter.value.trim().toLowerCase();
  if (!items.value || !q) return items.value ?? [];
  return items.value.filter((c) =>
    [c.receipt, c.timer, c.clubName, c.club?.slug ?? '', c.note].some((s) =>
      s.toLowerCase().includes(q),
    ),
  );
});

/** @param {import('../../api/captures.js').CaptureItem} c */
async function remove(c) {
  if (!window.confirm(`Delete capture ${c.receipt}? It can't be brought back.`)) return;
  await page.run(() => deleteCapture(c.receipt));
  if (!page.error.value) await load();
}

/**
 * @param {{ id: number, name: string }} club
 * @param {boolean} block
 */
async function setBlock(club, block) {
  if (
    block &&
    !window.confirm(`Stop ${club.name} sending timer captures? They can still email them.`)
  ) {
    return;
  }
  await page.run(() => setCaptureBlock(club.id, block));
  if (!page.error.value) await load();
}

/** @type {Record<string, string>} */
const MODES = {
  guided: 'guided test',
  'event-day': 'event day',
  live: 'live view',
  recording: 'event-day recording',
};

/** @param {number} bytes */
const size = (bytes) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 ** 2
      ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString();
/** @param {string[]} files */
const recordings = (files) => files.filter((f) => /\.axt(cap|rec)$/i.test(f)).length;
</script>

<template>
  <section class="stack" aria-labelledby="captures-h" data-testid="captures">
    <h2 id="captures-h">Timer captures</h2>
    <p class="muted">
      Recordings clubs sent from RM's timer test or an event day, each with the receipt the club was given. Each came from an RM paired with the club, and was checked and built again here before it was kept. They
      agreed they may be used, anonymized, as test data. They are private: never post one
      anywhere as it is.
      <template v-if="items">
        {{ usage.count.toLocaleString() }} of {{ limits.count.toLocaleString() }} kept, {{ size(usage.bytes) }} of {{ size(limits.bytes) }}.
      </template>
    </p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <div v-if="blocked.length" class="stack" data-testid="capture-blocks">
      <h3>Clubs stopped from sending</h3>
      <ul class="rows">
        <li v-for="b in blocked" :key="b.clubId" class="row">
          <span>{{ b.name }} <span class="muted">· {{ b.slug }} · since {{ when(b.blockedAt) }}</span></span>
          <span class="row-actions">
            <button class="btn" type="button" :disabled="page.busy.value" @click="setBlock({ id: b.clubId, name: b.name }, false)">Let send again</button>
          </span>
        </li>
      </ul>
    </div>
    <p v-if="items && items.length === 0" class="muted">No captures yet.</p>
    <template v-else-if="items">
      <label class="visually-hidden" for="captures-filter">Find a capture</label>
      <input id="captures-filter" v-model="filter" type="search" placeholder="Receipt, timer or club" autocomplete="off" />
      <ul class="rows">
        <li v-for="c in shown" :key="c.receipt" class="row">
          <span>
            <strong>{{ c.receipt }}</strong>
            <span class="muted">
              · {{ when(c.receivedAt) }} · {{ MODES[c.mode] ?? c.mode }}
              · {{ recordings(c.files) }} {{ recordings(c.files) === 1 ? 'recording' : 'recordings' }}, {{ size(c.size) }}
              <template v-if="c.rmVersion"> · RM {{ c.rmVersion }}</template>
              <template v-if="!c.downloadedAt"> · new</template>
            </span>
            <br />
            <span>{{ c.timer || 'Timer not named' }}<template v-if="c.club"> · {{ c.club.name }} <span class="muted">({{ c.club.slug }})</span></template><template v-else-if="c.clubName"> · {{ c.clubName }}</template></span>
            <template v-if="c.note"><br /><span class="muted note">{{ c.note }}</span></template>
          </span>
          <span class="row-actions">
            <a class="btn" :href="captureFileUrl(c.receipt)" :download="`${c.receipt}.zip`" @click="c.downloadedAt ??= Date.now()">Download</a>
            <button v-if="c.club && !c.club.blocked" class="btn" type="button" :disabled="page.busy.value" @click="setBlock(c.club, true)">Stop club</button>
            <button class="btn" type="button" :disabled="page.busy.value" @click="remove(c)">Delete</button>
          </span>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.note {
  white-space: pre-line;
}
</style>
