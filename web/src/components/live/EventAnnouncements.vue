<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- What the event announced today (A6): the newest messages as news until their time is up or
     the viewer closes them here, and every earlier one in a list that opens. -->
<script setup>
import { Megaphone, X } from '@lucide/vue';
import { computed, ref } from 'vue';
import { announcementKey, splitAnnouncements } from '../../domain/announcements.js';

const props = defineProps({
  /** @type {import('vue').PropType<import('../../domain/announcements.js').Announcement[]>} */
  items: { type: Array, required: true },
  /** Run groups by id, with colors safe to use. */
  /** @type {import('vue').PropType<Map<number, { name: string, color: string }>>} */
  runGroups: { type: Map, required: true },
  now: { type: Number, required: true },
  /** Where closed messages are remembered on this device: one per event. */
  storageKey: { type: String, required: true },
});

const storage = `rml_announcements:${props.storageKey}`;
/** @type {import('vue').Ref<Set<string>>} */
const closed = ref(new Set(read()));
const split = computed(() => splitAnnouncements(props.items, props.now, closed.value));

function read() {
  try {
    const value = JSON.parse(localStorage.getItem(storage) ?? '[]');
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

/** @param {import('../../domain/announcements.js').Announcement} a */
function close(a) {
  // Only messages RM still sends are worth remembering.
  const known = new Set(props.items.map(announcementKey));
  closed.value = new Set([...closed.value, announcementKey(a)].filter((k) => known.has(k)));
  try {
    localStorage.setItem(storage, JSON.stringify([...closed.value]));
  } catch {
    // Storage full or blocked: closed for this visit only.
  }
}

/** @param {number | null} id */
const groupOf = (id) => (id === null ? null : (props.runGroups.get(id) ?? null));
/** @param {number} ms */
const timeOf = (ms) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
</script>

<template>
  <div class="announcements" data-testid="announcements">
    <div class="news" role="status">
      <p v-for="a in split.news" :key="announcementKey(a)" class="announcement">
        <Megaphone :size="18" aria-hidden="true" />
        <span class="text">
          <strong v-if="groupOf(a.runGroupId)" class="to">
            <span class="swatch" :style="{ background: groupOf(a.runGroupId)?.color }" aria-hidden="true" />
            {{ groupOf(a.runGroupId)?.name }}:
          </strong>
          {{ a.text }}
          <span class="muted when">{{ timeOf(a.at) }}</span>
        </span>
        <button class="icon-btn" type="button" aria-label="Close announcement" @click="close(a)">
          <X :size="18" aria-hidden="true" />
        </button>
      </p>
    </div>
    <details v-if="split.earlier.length" class="earlier">
      <summary>Earlier announcements ({{ split.earlier.length }})</summary>
      <ul>
        <li v-for="a in split.earlier" :key="announcementKey(a)">
          <span class="muted when">{{ timeOf(a.at) }}</span>
          <span class="text">
            <strong v-if="groupOf(a.runGroupId)" class="to">
              <span class="swatch" :style="{ background: groupOf(a.runGroupId)?.color }" aria-hidden="true" />
              {{ groupOf(a.runGroupId)?.name }}:
            </strong>
            {{ a.text }}
          </span>
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.announcements {
  display: grid;
  gap: var(--space-2);
}
/* With nothing to show it takes no room, but it isn't hidden: a screen reader only speaks a message
   added to a region that was already there. */
.announcements:not(:has(p, details)) {
  position: absolute;
}
.news {
  display: grid;
  gap: var(--space-2);
}
.announcement {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
  background: var(--color-accent-soft);
  border: var(--border-width) solid var(--color-accent);
  border-radius: var(--radius-2);
}
.announcement > svg {
  flex: none;
}
.text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.swatch {
  display: inline-block;
  width: 0.75em;
  height: 0.75em;
  border-radius: 50%;
  border: var(--border-width) solid var(--color-border);
}
.when {
  font-size: var(--font-size-1);
  white-space: nowrap;
}
.earlier summary {
  cursor: pointer;
  padding: var(--space-2) 0;
  font-size: var(--font-size-1);
}
.earlier ul {
  display: grid;
  gap: var(--space-2);
  list-style: none;
  margin: 0;
  padding: 0;
}
.earlier li {
  display: flex;
  gap: var(--space-3);
  align-items: baseline;
}
</style>
