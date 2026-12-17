<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Header menu, for someone logged in: the clubs they are part of (any role), each leading to
     its own site. Loaded when opened, so pages don't pay for it until it's used. On phones it is
     also the account menu: the header's account and RM Live home links move into it, so a club's
     name keeps its room. -->
<script setup>
import { Check, ChevronDown, CircleUserRound } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue';
import { useRouter } from 'vue-router';
import { fetchMyClubs, fetchRejoins, startHandoff } from '../api/clubs.js';
import { useMediaQuery } from '../composables/useMediaQuery.js';
import { myClubsMenu } from '../domain/myClubsMenu.js';
import { useAuthStore } from '../stores/auth.js';
import { useSiteStore } from '../stores/site.js';

const site = useSiteStore();
const auth = useAuthStore();
const router = useRouter();

const open = ref(false);
const menuId = useId();
/** @type {import('vue').Ref<HTMLElement | null>} */
const root = ref(null);
/** @type {import('vue').Ref<HTMLButtonElement | null>} */
const button = ref(null);
/** @type {import('vue').Ref<HTMLElement | null>} */
const list = ref(null);
const shift = ref(0);
const EDGE_PX = 8;

/** @type {import('vue').Ref<import('../domain/myClubsMenu.js').MenuEntry[] | null>} */
const entries = ref(null);
const error = ref('');
const leaving = ref('');

const onPlatform = computed(() => site.kind === 'platform');
// Same width as the header's phone layout (AppHeader.vue), which hides the links this adds.
const compact = useMediaQuery('(max-width: 40rem)');
const buttonLabel = computed(() => (compact.value ? 'Account and clubs' : 'My clubs'));

/**
 * A page of the platform (live.axti.me): a path there, a full address from a club's site.
 * @param {string} path
 */
function platformHref(path) {
  if (onPlatform.value || !site.platformHome) return path;
  return new URL(path.replace(/^\//, ''), site.platformHome).href;
}

async function load() {
  error.value = '';
  try {
    // Asking to rejoin is a platform page, for verified accounts (L11).
    const askRejoins = onPlatform.value && auth.user?.emailVerified;
    const [mine, rejoin] = await Promise.all([
      fetchMyClubs(),
      askRejoins ? fetchRejoins().catch(() => ({ clubs: [] })) : { clubs: [] },
    ]);
    entries.value = myClubsMenu({
      clubs: mine.clubs,
      rejoins: rejoin.clubs,
      currentSlug: site.club?.slug ?? null,
      claimHref: platformHref('/claim'),
    });
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}

function placeList() {
  const el = list.value;
  if (!el) return;
  // Measured where it sits now, which includes the last shift (Vue hasn't redrawn yet).
  const rect = el.getBoundingClientRect();
  const left = rect.left - shift.value;
  const right = rect.right - shift.value;
  const viewport = document.documentElement.clientWidth;
  if (left < EDGE_PX) shift.value = EDGE_PX - left;
  else if (right > viewport - EDGE_PX) shift.value = viewport - EDGE_PX - right;
  else shift.value = 0;
}

/** @returns {HTMLElement[]} */
const items = () => [...(root.value?.querySelectorAll('[role="menuitem"]') ?? [])];

/** @param {PointerEvent} e */
function onOutside(e) {
  if (root.value && !root.value.contains(/** @type {Node} */ (e.target))) close(false);
}

async function show() {
  open.value = true;
  document.addEventListener('pointerdown', onOutside);
  window.addEventListener('resize', placeList);
  await nextTick();
  placeList();
  items()[0]?.focus();
  // Read again on every open: a club may have been approved or claimed since.
  await load();
  if (!open.value) return;
  await nextTick();
  placeList();
  if (root.value?.contains(document.activeElement)) items()[0]?.focus();
}

/** @param {boolean} [refocus] */
function close(refocus = true) {
  open.value = false;
  document.removeEventListener('pointerdown', onOutside);
  window.removeEventListener('resize', placeList);
  if (refocus) button.value?.focus();
}
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside);
  window.removeEventListener('resize', placeList);
});

/** A plain left click, not one that opens a new tab or window. @param {MouseEvent} e */
const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/**
 * From live.axti.me, carry the login over to the club's site (sessions belong to one host), so
 * its admin pages open without logging in again. A new tab just opens the site.
 * @param {MouseEvent} e
 * @param {import('../domain/myClubsMenu.js').MenuEntry} entry
 */
async function goToClub(e, entry) {
  if (!onPlatform.value || entry.kind !== 'site' || !entry.href || !plainClick(e)) return;
  e.preventDefault();
  leaving.value = entry.slug;
  try {
    const { url } = await startHandoff(entry.slug);
    const target = new URL(url);
    target.searchParams.set('next', '/');
    window.location.assign(target.href);
  } catch {
    // The site is public; they can log in there if they need to.
    window.location.assign(entry.href);
  }
}

/**
 * A page of this site opens in the app, without reloading.
 * @param {MouseEvent} e
 * @param {string} path
 */
function goHere(e, path) {
  if (!plainClick(e)) return;
  e.preventDefault();
  close(false);
  router.push(path);
}

/**
 * Platform pages open in the app from the platform; from a club's site they are other pages.
 * @param {MouseEvent} e
 * @param {string} path
 */
function goToPlatform(e, path) {
  if (onPlatform.value) goHere(e, path);
}

/** Arrow keys move through the list; Escape and Tab close it. @param {KeyboardEvent} e */
function onKey(e) {
  const all = items();
  const at = all.indexOf(/** @type {HTMLElement} */ (document.activeElement));
  if (e.key === 'Escape') {
    e.preventDefault();
    close();
  } else if (e.key === 'Tab') {
    close(false);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    all[(at + step + all.length) % all.length]?.focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    all[e.key === 'Home' ? 0 : all.length - 1]?.focus();
  }
}
</script>

<template>
  <div ref="root" class="clubs-menu">
    <button
      ref="button"
      class="btn btn-link clubs-menu-button"
      type="button"
      :aria-label="buttonLabel"
      :title="buttonLabel"
      aria-haspopup="menu"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="menuId"
      data-testid="header-clubs"
      @click="open ? close() : show()"
    >
      <span class="clubs-menu-label">My clubs</span>
      <!-- Phones: an icon, so the club's name keeps its room; aria-label names it. -->
      <CircleUserRound :size="22" aria-hidden="true" class="clubs-menu-icon" />
      <ChevronDown :size="16" aria-hidden="true" class="clubs-menu-chevron" :class="{ open }" />
    </button>
    <div
      v-if="open"
      :id="menuId"
      ref="list"
      class="clubs-list"
      role="menu"
      :aria-label="buttonLabel"
      :aria-busy="entries === null && !error ? 'true' : 'false'"
      :style="shift ? { transform: `translateX(${shift}px)` } : undefined"
      data-testid="clubs-menu"
      @keydown="onKey"
    >
      <template v-if="compact">
        <a
          href="/account"
          role="menuitem"
          tabindex="-1"
          class="clubs-item"
          data-testid="clubs-menu-me"
          @click="goHere($event, '/account')"
        >
          <span class="clubs-text">
            <span class="clubs-name">{{ auth.user?.name || 'Account' }}</span>
            <span class="clubs-note">Your account</span>
          </span>
        </a>
        <a
          v-if="site.club && site.platformHome"
          :href="site.platformHome"
          role="menuitem"
          tabindex="-1"
          class="clubs-item"
          data-testid="clubs-menu-platform"
        >
          <span class="clubs-text">
            <span class="clubs-name">RM Live home</span>
            <span class="clubs-note">Every club, live today</span>
          </span>
        </a>
        <hr class="clubs-sep" />
        <p class="clubs-heading" aria-hidden="true">My clubs</p>
      </template>
      <p v-if="error" class="clubs-status alert" role="alert">{{ error }}</p>
      <p v-else-if="entries === null" class="clubs-status muted" role="status">Loading your clubs…</p>
      <p v-else-if="entries.length === 0" class="clubs-status muted">
        You're not part of a club here yet. Ask one of a club's Admins to invite you, or register
        yours.
      </p>
      <template v-for="entry in entries ?? []" :key="entry.key">
        <a
          v-if="entry.href"
          :href="entry.href"
          role="menuitem"
          tabindex="-1"
          class="clubs-item"
          :class="{ current: entry.current }"
          :aria-current="entry.current ? 'page' : undefined"
          :data-club="entry.slug"
          :data-kind="entry.kind"
          @click="goToClub($event, entry)"
        >
          <span class="clubs-text">
            <span class="clubs-name">{{ entry.name }}</span>
            <span class="clubs-note">
              {{ leaving === entry.slug ? 'Opening…' : entry.current ? `${entry.note} · you're here` : entry.note }}
            </span>
          </span>
          <Check v-if="entry.current" :size="18" aria-hidden="true" />
        </a>
        <div
          v-else
          role="menuitem"
          tabindex="-1"
          aria-disabled="true"
          class="clubs-item disabled"
          :data-club="entry.slug"
          :data-kind="entry.kind"
        >
          <span class="clubs-text">
            <span class="clubs-name">{{ entry.name }}</span>
            <span class="clubs-note">{{ entry.note }}</span>
          </span>
        </div>
      </template>
      <hr class="clubs-sep" />
      <a
        v-if="!(compact && onPlatform)"
        :href="platformHref('/account')"
        role="menuitem"
        tabindex="-1"
        class="clubs-item clubs-footer"
        data-testid="clubs-menu-account"
        @click="goToPlatform($event, '/account')"
      >
        Manage your clubs
      </a>
      <a
        :href="platformHref('/clubs/new')"
        role="menuitem"
        tabindex="-1"
        class="clubs-item clubs-footer"
        @click="goToPlatform($event, '/clubs/new')"
      >
        Register a club
      </a>
    </div>
  </div>
</template>

<style scoped>
.clubs-menu {
  position: relative;
}
.clubs-menu-button {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  white-space: nowrap;
}
.clubs-menu-icon {
  display: none;
}
.clubs-menu-chevron.open {
  transform: rotate(180deg);
}
.clubs-list {
  position: absolute;
  z-index: 40;
  top: calc(100% + var(--space-1));
  right: 0;
  width: max-content;
  min-width: 16rem;
  max-width: min(22rem, calc(100vw - 2 * var(--space-2)));
  max-height: calc(100dvh - 5rem); /* tokens-ok: room below the header */
  overflow-y: auto;
  padding: var(--space-1);
  background: var(--color-surface);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-2);
  box-shadow: var(--shadow-2);
}
.clubs-status {
  margin: 0;
  padding: var(--space-2) var(--space-3);
}
.clubs-item {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  width: 100%;
  min-height: var(--tap-target);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-1);
  color: var(--color-text);
  text-decoration: none;
}
.clubs-item:hover,
.clubs-item:focus-visible {
  background: var(--color-bg);
}
.clubs-item.disabled {
  cursor: default;
}
.clubs-text {
  display: grid;
  flex: 1;
  min-width: 0;
}
.clubs-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.clubs-item.current .clubs-name {
  font-weight: 700;
}
.clubs-item.disabled .clubs-name {
  color: var(--color-text-muted);
}
.clubs-note {
  font-size: var(--font-size-1);
  color: var(--color-text-muted);
}
.clubs-footer {
  color: var(--color-accent);
}
.clubs-heading {
  margin: 0;
  padding: var(--space-1) var(--space-3) 0;
  font-size: var(--font-size-1);
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.clubs-sep {
  margin: var(--space-1) 0;
  border: 0;
  border-top: var(--border-width) solid var(--color-border);
}
@media (max-width: 40rem) {
  .clubs-menu-label {
    display: none;
  }
  .clubs-menu-icon {
    display: block;
  }
  .clubs-menu-button {
    min-height: var(--tap-target);
    color: var(--color-text);
  }
}
</style>
