<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's photos on RM Live (L20): reports from viewers waiting, space used, and each
     event's photos to hide, show again or (Admins) delete. A hidden photo stays hidden whatever
     RM sends later; a deleted one also loses its files here. -->
<script setup>
import { computed, onMounted, ref } from 'vue';
import {
  deleteEventPhotos,
  deletePhoto,
  dismissPhotoReport,
  fetchEventPhotosAdmin,
  fetchPhotoAdmin,
  setPhotoHidden,
} from '../api/clubAdmin.js';
import { useForm } from '../composables/useForm.js';

const props = defineProps({ isAdmin: { type: Boolean, default: false } });

const REASONS = {
  me: 'Someone in it wants it taken down',
  inappropriate: 'Shouldn’t be shown',
  other: 'Something else',
};

/** @type {import('vue').Ref<Awaited<ReturnType<typeof fetchPhotoAdmin>> | null>} */
const info = ref(null);
/** The event whose photos are open, by address. */
const openEvent = ref('');
/** @type {import('vue').Ref<import('../api/clubAdmin.js').AdminPhoto[]>} */
const photos = ref([]);
const page = useForm();
const note = ref('');

async function load() {
  const result = await page.run(fetchPhotoAdmin);
  if (result) info.value = result;
  if (openEvent.value) await loadEvent(openEvent.value);
}
onMounted(load);

/** @param {string} pathId */
async function loadEvent(pathId) {
  const result = await page.run(() => fetchEventPhotosAdmin(pathId));
  if (result) photos.value = result.photos;
}

/** @param {string} pathId */
async function toggleEvent(pathId) {
  if (openEvent.value === pathId) {
    openEvent.value = '';
    photos.value = [];
    return;
  }
  openEvent.value = pathId;
  photos.value = [];
  await loadEvent(pathId);
}

/** @param {() => Promise<unknown>} action @param {string} [done] */
async function act(action, done = '') {
  note.value = '';
  const ok = await page.run(async () => {
    await action();
    return true;
  });
  if (!ok) return;
  note.value = done;
  await load();
}

/** @param {{ sha256: string }} p @param {boolean} hidden */
const hide = (p, hidden) =>
  act(() => setPhotoHidden(p.sha256, hidden), hidden ? 'The photo is hidden.' : 'The photo shows again.');

/** @param {{ sha256: string }} p */
function remove(p) {
  if (!window.confirm('Delete this photo from RM Live? It stays hidden even if RM sends it again.')) return;
  act(() => deletePhoto(p.sha256), 'The photo was deleted.');
}

/** @param {import('../api/clubAdmin.js').PhotoEvent} e */
function removeAll(e) {
  const ask = `Delete all ${e.photos} photos of ${e.name || 'this event'} from RM Live? They stay hidden even if RM sends them again; new photos RM sends still show.`;
  if (!window.confirm(ask)) return;
  act(() => deleteEventPhotos(e.pathId), `The photos of ${e.name || 'the event'} were deleted.`);
}

/** @param {import('../api/clubAdmin.js').PhotoReport} r */
const dismiss = (r) => act(() => dismissPhotoReport(r.id), 'The report was dismissed.');

const GB = 2 ** 30;
/** @param {{ bytes: number, quotaBytes: number } | null | undefined} u */
function spaceOf(u) {
  if (!u) return null;
  const used = u.bytes >= GB ? `${(u.bytes / GB).toFixed(1)} GB` : `${Math.ceil(u.bytes / 2 ** 20)} MB`;
  return { used, of: `${Math.round(u.quotaBytes / GB)} GB`, percent: Math.min(100, (u.bytes / u.quotaBytes) * 100) };
}
const usage = computed(() => spaceOf(info.value?.usage));
// Originals and private photos RM keeps on live (L21), never shown on the pages.
const backups = computed(() => spaceOf(info.value?.backups));
/** @param {number} ms */
const when = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<template>
  <section id="photos" class="card stack" aria-labelledby="photos-admin-h" data-testid="club-photos-admin">
    <h2 id="photos-admin-h">Photos</h2>
    <p class="muted">
      Photos approved on RM show on the events' pages. Hide one to take it off the pages; it stays
      hidden even if RM sends it again.
    </p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="note" class="muted" role="status">{{ note }}</p>
    <template v-if="info">
      <div v-if="backups" class="usage" data-testid="photo-backup-usage">
        <span>
          Photo backups (originals, kept private): {{ info.backups?.count }}, {{ backups.used }} of
          {{ backups.of }}
        </span>
        <meter min="0" max="100" :value="backups.percent" :high="90" aria-label="Photo backup space used" />
      </div>
      <p v-if="!info.enabled" class="muted">Photos aren't set up on this server.</p>
      <template v-else>
        <div v-if="usage" class="usage">
          <span>Space used: {{ usage.used }} of {{ usage.of }}</span>
          <meter min="0" max="100" :value="usage.percent" :high="90" aria-label="Photo space used" />
        </div>

        <section v-if="info.reports.length" class="stack" aria-labelledby="photo-reports-h">
          <h3 id="photo-reports-h">Reports waiting ({{ info.reports.length }})</h3>
          <ul class="rows">
            <li v-for="r in info.reports" :key="r.id" class="row" data-testid="photo-report-row">
              <span class="report">
                <img v-if="r.thumbUrl" :src="r.thumbUrl" alt="" class="thumb" />
                <span class="report-text">
                  <strong>{{ REASONS[r.reason] }}</strong>
                  <span v-if="r.note">“{{ r.note }}”</span>
                  <span class="muted">{{ r.eventName || r.pathId }} · {{ when(r.createdAt) }}</span>
                </span>
              </span>
              <span class="row-actions">
                <button class="btn" type="button" :disabled="page.busy.value" @click="hide(r, true)">Hide photo</button>
                <button class="btn" type="button" :disabled="page.busy.value" @click="dismiss(r)">Keep showing</button>
              </span>
            </li>
          </ul>
        </section>

        <p v-if="!info.events.length" class="muted">No photos yet.</p>
        <ul v-else class="rows">
          <li v-for="e in info.events" :key="e.pathId" class="stack">
            <div class="row">
              <span>
                <strong>{{ e.name || e.pathId }}</strong>
                <span class="muted"> · {{ e.date }} · {{ e.photos }} photos<template v-if="e.hidden"> · {{ e.hidden }} hidden</template></span>
              </span>
              <span class="row-actions">
                <button
                  class="btn"
                  type="button"
                  :aria-expanded="openEvent === e.pathId"
                  :disabled="page.busy.value"
                  data-testid="photos-event-open"
                  @click="toggleEvent(e.pathId)"
                >{{ openEvent === e.pathId ? 'Close' : 'Photos' }}</button>
                <button v-if="props.isAdmin" class="btn" type="button" :disabled="page.busy.value" @click="removeAll(e)">Delete all</button>
              </span>
            </div>
            <ul v-if="openEvent === e.pathId" class="admin-grid">
              <li v-for="p in photos" :key="p.id" class="admin-photo" :class="{ hidden: p.hidden }" data-testid="admin-photo">
                <a v-if="p.url" :href="p.url" target="_blank" rel="noopener">
                  <img :src="p.thumbUrl ?? ''" :alt="p.caption || 'Photo'" class="thumb-large" loading="lazy" />
                </a>
                <span v-else class="muted gone">Waiting for its files</span>
                <span class="small">
                  {{ p.caption || (p.kind === 'vehicle' ? 'Car photo' : '') }}
                  <template v-if="p.hidden"> · hidden</template>
                  <template v-if="p.reports"> · {{ p.reports === 1 ? '1 report' : `${p.reports} reports` }}</template>
                </span>
                <span class="row-actions">
                  <button class="btn" type="button" :disabled="page.busy.value" @click="hide(p, !p.hidden)">{{ p.hidden ? 'Show' : 'Hide' }}</button>
                  <button v-if="props.isAdmin" class="btn" type="button" :disabled="page.busy.value" @click="remove(p)">Delete</button>
                </span>
              </li>
            </ul>
          </li>
        </ul>
      </template>
    </template>
  </section>
</template>

<style scoped>
.usage,
.report-text,
.admin-photo {
  display: grid;
  gap: var(--space-1);
}
.usage meter {
  width: 100%;
  max-width: 24rem;
}
.report {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.thumb {
  width: 6rem;
  height: 4rem;
  object-fit: cover;
  border-radius: var(--radius-1);
}
.admin-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
  gap: var(--space-3);
  list-style: none;
  margin: 0;
  padding: 0;
}
.thumb-large {
  display: block;
  width: 100%;
  aspect-ratio: 3 / 2;
  object-fit: cover;
  border-radius: var(--radius-1);
}
.admin-grid .hidden img {
  opacity: 0.45;
}
.gone {
  display: grid;
  place-items: center;
  aspect-ratio: 3 / 2;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-1);
}
.small {
  font-size: var(--font-size-1);
}
</style>
