// SPDX-License-Identifier: GPL-3.0-only
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.js';
import { useSiteStore } from './stores/site.js';
import { initTheme } from './theme.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/utilities.css';

initTheme();
const pinia = createPinia();
const app = createApp(App).use(pinia).use(router);

// Which site this is (platform or a club) decides what every page shows, so find out first.
await useSiteStore(pinia).load();
app.mount('#app');
