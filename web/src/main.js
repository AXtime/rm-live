// SPDX-License-Identifier: AGPL-3.0-only
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { setUnauthorizedHandler } from './api/client.js';
import { router } from './router.js';
import { useAuthStore } from './stores/auth.js';
import { useSiteStore } from './stores/site.js';
import { initTheme } from './theme.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/utilities.css';

initTheme();
const pinia = createPinia();
const app = createApp(App).use(pinia);

// Which site this is (platform or a club) decides what every page shows, so find out first.
await useSiteStore(pinia).load();
// Installing the router starts the first navigation, and its guards read the site.
app.use(router);

// A 401 means the session ended (logged out elsewhere, expired, password reset): forget it, and
// send the visitor to log in if the page needs an account.
setUnauthorizedHandler(() => {
  useAuthStore(pinia).sessionEnded();
  const current = router.currentRoute.value;
  if (current.meta.auth === 'required') {
    router.replace({ name: 'login', query: { next: current.fullPath } });
  }
});
useAuthStore(pinia).ensureLoaded();
app.mount('#app');
