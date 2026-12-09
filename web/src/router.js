// SPDX-License-Identifier: GPL-3.0-only
import { createRouter, createWebHistory } from 'vue-router';

/**
 * One build serves the platform (live.axti.me) and every club (<slug>.axti.me). The home route
 * shows the page for whichever site this is; club and platform routes are added by later chunks.
 * @type {import('vue-router').RouteRecordRaw[]}
 */
export const routes = [
  {
    path: '/',
    name: 'home',
    component: () => import('./views/HomeView.vue'),
    meta: { layout: 'public' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('./views/NotFoundView.vue'),
    meta: { layout: 'public' },
  },
];

export const router = createRouter({ history: createWebHistory(), routes });
