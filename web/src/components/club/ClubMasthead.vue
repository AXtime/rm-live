<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- The top of a club's home page: monogram, name, what the club is, and the club's pages. -->
<script setup>
import { ExternalLink, Share } from '@lucide/vue';
import { computed, ref } from 'vue';
import { monogram } from '../../domain/clubHome.js';

const props = defineProps({
  /** @type {import('vue').PropType<{ name: string, shortName?: string, website?: string | null, nationalBody?: string | null }>} */
  club: { type: Object, required: true },
  season: { type: String, default: '' },
  seasonEvents: { type: Number, default: 0 },
  hasStandings: { type: Boolean, default: false },
  hasArchive: { type: Boolean, default: false },
});

const mark = computed(() => monogram(props.club));
// Only a web address is a link: the club typed it, so nothing else is trusted as one.
const website = computed(() => {
  const url = props.club.website ?? '';
  return /^https?:\/\//i.test(url) ? url : '';
});
const shared = ref('');

async function share() {
  const url = window.location.origin;
  try {
    if (navigator.share) {
      await navigator.share({ title: props.club.name, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    shared.value = 'Link copied';
  } catch {
    // The viewer closed the share sheet, or the clipboard is blocked: nothing to say.
  }
}
</script>

<template>
  <section class="masthead" aria-labelledby="club-name">
    <div class="masthead-inner">
      <div class="masthead-top">
        <div class="monogram" aria-hidden="true">{{ mark }}</div>
        <div class="masthead-text">
          <h1 id="club-name">{{ club.name }}</h1>
          <p class="masthead-meta">
            <span v-if="club.nationalBody">{{ club.nationalBody }}</span>
            <span v-if="season && seasonEvents">{{ season }} season · {{ seasonEvents }} {{ seasonEvents === 1 ? 'event' : 'events' }}</span>
            <a v-if="website" :href="website" rel="noopener">Club website <ExternalLink :size="14" aria-hidden="true" /></a>
          </p>
        </div>
        <div class="masthead-actions">
          <button class="btn" type="button" @click="share">
            <Share :size="18" aria-hidden="true" />
            Share
          </button>
          <span class="muted" role="status">{{ shared }}</span>
        </div>
      </div>
      <nav class="club-tabs" aria-label="Club">
        <RouterLink to="/" class="active">Home</RouterLink>
        <a href="#events">Events</a>
        <RouterLink v-if="hasStandings" to="/standings">Standings</RouterLink>
        <RouterLink v-if="hasArchive" to="/results">Results archive</RouterLink>
      </nav>
    </div>
  </section>
</template>

<style scoped>
.masthead {
  background: var(--color-surface);
  border-bottom: var(--border-width) solid var(--color-border);
}
.masthead-inner {
  max-width: 75rem;
  margin-inline: auto;
  padding: var(--space-5) var(--space-4) 0;
  display: grid;
  gap: var(--space-4);
}
.masthead-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-4);
}
.monogram {
  flex: none;
  display: grid;
  place-items: center;
  width: 3.25rem;
  height: 3.25rem;
  border-radius: var(--radius-3);
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-weight: 800;
  font-size: var(--font-size-1);
  letter-spacing: 0.02em;
}
.masthead-text {
  flex: 1;
  min-width: 0;
}
h1 {
  margin: 0;
  font-size: var(--font-size-4);
  line-height: 1.15;
}
.masthead-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-4);
  margin: var(--space-1) 0 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-1);
}
.masthead-meta a {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  text-decoration: none;
  font-weight: 600;
}
.masthead-actions {
  display: none;
  align-items: center;
  gap: var(--space-3);
}
.club-tabs {
  display: flex;
  gap: var(--space-1);
  overflow-x: auto;
  margin-bottom: calc(-1 * var(--border-width));
}
.club-tabs a {
  padding: var(--space-2) var(--space-3);
  border-bottom: 3px solid transparent; /* tokens-ok: the tab underline */
  color: var(--color-text-muted);
  text-decoration: none;
  white-space: nowrap;
}
.club-tabs a:hover {
  color: var(--color-text);
}
.club-tabs a.active {
  border-bottom-color: var(--color-accent);
  color: var(--color-text);
  font-weight: 700;
}
@media (min-width: 48rem) {
  .masthead-inner {
    padding: var(--space-6) var(--space-6) 0;
    gap: var(--space-5);
  }
  .monogram {
    width: 4.75rem;
    height: 4.75rem;
    font-size: var(--font-size-3);
  }
  h1 {
    font-size: var(--font-size-5);
  }
  .masthead-meta {
    font-size: var(--font-size-2);
  }
  .masthead-actions {
    display: flex;
  }
}
</style>
