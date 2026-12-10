<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The club's events on RM Live (L8, CA-04, SY-11): hide one from the public pages, ask RM to
     send it whole again, or (Admins) delete it. -->
<script setup>
import { onMounted, ref } from 'vue';
import { deleteEvent, fetchAdminEvents, resyncEvent, setEventHidden } from '../api/clubAdmin.js';
import { useForm } from '../composables/useForm.js';

const props = defineProps({ isAdmin: { type: Boolean, default: false } });

/** @type {import('vue').Ref<import('../api/clubAdmin.js').AdminEvent[]>} */
const events = ref([]);
const page = useForm();
const note = ref('');

async function load() {
  const result = await page.run(fetchAdminEvents);
  if (result) events.value = result.events;
}
onMounted(load);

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

/** @param {import('../api/clubAdmin.js').AdminEvent} e */
const toggle = (e) => act(() => setEventHidden(e.pathId, !e.hidden));

/** @param {import('../api/clubAdmin.js').AdminEvent} e */
const resync = (e) =>
  act(
    () => resyncEvent(e.pathId),
    `RM will send ${e.name || 'the event'} whole the next time it sends results for it.`,
  );

/** @param {import('../api/clubAdmin.js').AdminEvent} e */
function remove(e) {
  const ask = `Delete ${e.name || 'this event'} and its results from RM Live? If RM still publishes it, it comes back the next time RM sends it; hide it to keep it off the pages.`;
  if (!window.confirm(ask)) return;
  act(() => deleteEvent(e.pathId), `${e.name || 'The event'} was deleted.`);
}
</script>

<template>
  <section class="card stack" aria-labelledby="events-admin-h" data-testid="club-events-admin">
    <h2 id="events-admin-h">Events</h2>
    <p class="muted">
      Hidden events stay out of the club's pages while RM keeps updating them. Resync asks RM to
      send an event whole, for example if its results here look wrong.
    </p>
    <p v-if="page.error.value" class="alert" role="alert">{{ page.error.value }}</p>
    <p v-if="note" class="muted" role="status">{{ note }}</p>
    <p v-if="!events.length && !page.busy.value" class="muted">No events yet.</p>
    <ul v-else class="rows">
      <li v-for="e in events" :key="e.pathId" class="row">
        <span>
          <RouterLink v-if="!e.hidden" :to="`/e/${e.pathId}`"><strong>{{ e.name || e.pathId }}</strong></RouterLink>
          <strong v-else>{{ e.name || e.pathId }}</strong>
          <span class="muted">
            · {{ e.date }} · {{ e.source === 'rm2' ? 'RM 2.3' : 'RM 3' }}<template v-if="e.hidden"> · hidden</template><template v-if="e.resyncRequested"> · waiting for RM</template>
          </span>
        </span>
        <span class="row-actions">
          <button class="btn" type="button" :disabled="page.busy.value" @click="toggle(e)">{{ e.hidden ? 'Show' : 'Hide' }}</button>
          <button class="btn" type="button" :disabled="page.busy.value || e.resyncRequested" @click="resync(e)">Resync</button>
          <button v-if="props.isAdmin" class="btn" type="button" :disabled="page.busy.value" @click="remove(e)">Delete</button>
        </span>
      </li>
    </ul>
  </section>
</template>

