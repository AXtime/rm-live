/*!
* vue-router v5.6.1
* (c) 2026 Eduardo San Martin Morote
* @license MIT
*/
import { a as routerViewOnRouteRenderedKey, b as toValueWithArgs, f as assign, h as isArray, i as routerViewLocationKey, l as createRouterError, m as isAbsolutePath, n as routeLocationKey, p as identityFn, r as routerKey, s as diagnostics, u as isNavigationFailure, y as noop } from "../injectionSymbols-B38fr3Ur.js";
import { c as useCallbacks, d as stringifyQuery, f as getSavedScrollPosition, h as scrollToPosition, i as guardToPromiseFn, m as saveScrollPosition, n as extractChangingRecords, r as extractComponentsGuards, t as addDevtools } from "../devtools-BbgG-2Xl.js";
import { D as encodeQueryValue, E as encodeQueryKey, O as isBrowser, S as decode, T as encodePath, b as PLUS_RE, c as START_LOCATION_NORMALIZED, h as resolveRelativePath, l as createReactiveRoute, m as removeTrailingSlash, u as isSameRouteLocation, v as BACKSLASH_RE, w as encodeParam, x as commonEncode, y as ENC_SPACE_RE } from "../RouterLink-CPUnr16d.js";
import { n as useRouter } from "../useApi--qCRhwkd.js";
import { n as useLink, t as RouterLink } from "../RouterLink-CczMaZjt.js";
import { c as withLoaderContext, d as INITIAL_DATA_KEY, f as IS_SSR_KEY, g as reroute, h as NavigationResult, i as isDataLoader, l as ABORT_CONTROLLER_KEY, m as PENDING_LOCATION_KEY, n as toLazyValue, o as setCurrentContext, p as LOADER_SET_KEY, r as getCurrentContext, s as trackRoute, t as createDataLoader, u as APP_KEY } from "../createDataLoader-D_cYold0.js";
import { getCurrentScope, inject, nextTick, onActivated, onDeactivated, onMounted, onScopeDispose, onUnmounted, provide, shallowRef, toValue, unref, warn as warn$1 } from "vue";
// src/experimental/route-resolver/resolver-abstract.ts
/**
* Checks if a location is absolute, meaning it has a `name` or an absolute `path`.
*
* @param to - The location to check.
* @returns `true` if the location is absolute, `false` otherwise.
*/
const isAbsoluteLocation = (to) => typeof to === "string" ? to.startsWith("/") : to.name != null || !!to.path?.startsWith("/");
/**
* Common properties for a location that couldn't be matched. This ensures
* having the same name while having a `path`, `query` and `hash` that change.
*/
const NO_MATCH_LOCATION = {
	name: process.env.NODE_ENV !== "production" ? Symbol("no-match") : Symbol(),
	params: {},
	matched: []
};
// src/experimental/router.ts
function normalizeRouteRecord(record) {
	if (process.env.NODE_ENV !== "production" && !record.aliasOf && "beforeEnter" in record && record.beforeEnter) diagnostics.VUE_ROUTER_D0001({ name: record.name == null ? "(unnamed)" : String(record.name) });
	const normalizedRecord = {
		meta: {},
		props: {},
		...record,
		instances: {},
		leaveGuards: /* @__PURE__ */ new Set(),
		updateGuards: /* @__PURE__ */ new Set()
	};
	Object.defineProperty(normalizedRecord, "mods", { value: {} });
	return normalizedRecord;
}
/**
* Creates an experimental Router that allows passing a resolver instead of a
* routes array. This router does not have `addRoute()` and `removeRoute()`
* methods and is meant to be used with file-based routing thanks to
* vue-router/vite or vue-router/unplugin resolver generation in
* `'vue-router/auto-resolver'`.
*
* @param options - Options to initialize the router
*/
function experimental_createRouter(options) {
	let { resolver, stringifyQuery: stringifyQuery$1 = stringifyQuery, history: routerHistory } = options;
	const beforeGuards = useCallbacks();
	const beforeResolveGuards = useCallbacks();
	const afterGuards = useCallbacks();
	const currentRoute = shallowRef(START_LOCATION_NORMALIZED);
	let pendingLocation = START_LOCATION_NORMALIZED;
	if (isBrowser && options.scrollBehavior) history.scrollRestoration = "manual";
	function resolve(...[to, currentLocation]) {
		if (process.env.NODE_ENV !== "production" && !currentLocation && typeof to === "object" && to.name == null && to.path == null && currentRoute.value === START_LOCATION_NORMALIZED) diagnostics.VUE_ROUTER_R0130({ location: to });
		const matchedRoute = resolver.resolve(to, currentLocation ?? (isAbsoluteLocation(to) ? void 0 : currentRoute.value));
		const href = routerHistory.createHref(matchedRoute.fullPath);
		if (process.env.NODE_ENV !== "production") {
			if (href.startsWith("//")) warn$1(`Location ${JSON.stringify(to)} resolved to "${href}". A resolved location cannot start with multiple slashes.`);
		}
		return assign(matchedRoute, {
			redirectedFrom: void 0,
			href,
			meta: mergeMetaFields(matchedRoute.matched)
		});
	}
	function checkCanceledNavigation(to, from) {
		if (pendingLocation !== to) return createRouterError(8, {
			from,
			to
		});
	}
	const push = (...args) => pushWithRedirect(resolve(...args));
	const replace = (...args) => pushWithRedirect(resolve(...args), true);
	function handleRedirectRecord(to, from) {
		const redirect = to.matched.at(-1)?.redirect;
		if (redirect) {
			const target = typeof redirect === "function" ? redirect(to, from) : redirect;
			if (process.env.NODE_ENV !== "production" && !isAbsoluteLocation(target)) throw diagnostics.VUE_ROUTER_R0008({
				target: JSON.stringify(target, null, 2),
				to: to.fullPath
			});
			return target;
		}
	}
	function pushWithRedirect(to, replace, redirectedFrom) {
		replace = to.replace ?? replace;
		pendingLocation = to;
		if (process.env.NODE_ENV !== "production" && !to.matched.length) diagnostics.VUE_ROUTER_R0004({ location: to });
		const from = currentRoute.value;
		const data = to.state;
		const force = to.force;
		const shouldRedirect = handleRedirectRecord(to, from);
		if (shouldRedirect) return pushWithRedirect({
			...resolve(shouldRedirect),
			state: typeof shouldRedirect === "object" ? assign({}, data, shouldRedirect.state) : data,
			force
		}, replace, redirectedFrom || to);
		const toLocation = to;
		toLocation.redirectedFrom = redirectedFrom;
		let failure;
		if (!force && isSameRouteLocation(stringifyQuery$1, from, to)) {
			failure = createRouterError(16, {
				to: toLocation,
				from
			});
			handleScroll(from, from);
		}
		return (failure ? Promise.resolve(failure) : navigate(toLocation, from)).catch((error) => isNavigationFailure(error) ? isNavigationFailure(error, 2) ? error : markAsReady(error) : triggerError(error, toLocation, from)).then((failure) => {
			if (failure) {
				if (isNavigationFailure(failure, 2)) {
					const redirectTo = resolve(failure.to, isAbsoluteLocation(failure.to) ? void 0 : toLocation);
					if (process.env.NODE_ENV !== "production" && isSameRouteLocation(stringifyQuery$1, redirectTo, toLocation) && redirectedFrom && (redirectedFrom._count = redirectedFrom._count ? redirectedFrom._count + 1 : 1) > 30) {
						warn$1(`Detected a possibly infinite redirection in a navigation guard when going from "${from.fullPath}" to "${toLocation.fullPath}". Aborting to avoid a Stack Overflow.\n Are you always returning a new location within a navigation guard? That would lead to this error. Only return when redirecting or aborting, that should fix this. This might break in production if not fixed.`);
						return Promise.reject(/* @__PURE__ */ new Error("Infinite redirect in navigation guard"));
					}
					return pushWithRedirect({
						...redirectTo,
						state: typeof failure.to === "object" ? assign({}, data, failure.to.state) : data,
						force
					}, replace, redirectedFrom || toLocation);
				}
			} else failure = finalizeNavigation(toLocation, from, true, replace, data);
			triggerAfterEach(toLocation, from, failure);
			return failure;
		});
	}
	/**
	* Helper to reject and skip all navigation guards if a new navigation happened
	* @param to
	* @param from
	*/
	function checkCanceledNavigationAndReject(to, from) {
		const error = checkCanceledNavigation(to, from);
		return error ? Promise.reject(error) : Promise.resolve();
	}
	function runWithContext(fn) {
		const app = installedApps.values().next().value;
		return app?.runWithContext ? app.runWithContext(fn) : fn();
	}
	function navigate(to, from) {
		let guards;
		const [leavingRecords, updatingRecords, enteringRecords] = extractChangingRecords(to, from);
		guards = extractComponentsGuards(leavingRecords.reverse(), "beforeRouteLeave", to, from);
		for (const record of leavingRecords) record.leaveGuards.forEach((guard) => {
			guards.push(guardToPromiseFn(guard, to, from));
		});
		const canceledNavigationCheck = checkCanceledNavigationAndReject.bind(null, to, from);
		guards.push(canceledNavigationCheck);
		return runGuardQueue(guards).then(() => {
			guards = [];
			for (const guard of beforeGuards.list()) guards.push(guardToPromiseFn(guard, to, from));
			guards.push(canceledNavigationCheck);
			return runGuardQueue(guards);
		}).then(() => {
			guards = extractComponentsGuards(updatingRecords, "beforeRouteUpdate", to, from);
			for (const record of updatingRecords) record.updateGuards.forEach((guard) => {
				guards.push(guardToPromiseFn(guard, to, from));
			});
			guards.push(canceledNavigationCheck);
			return runGuardQueue(guards);
		}).then(() => {
			guards = [];
			for (const record of enteringRecords) if (record.beforeEnter) {
				if (isArray(record.beforeEnter)) for (const beforeEnter of record.beforeEnter) guards.push(guardToPromiseFn(beforeEnter, to, from));
				else guards.push(guardToPromiseFn(record.beforeEnter, to, from));
			}
			guards.push(canceledNavigationCheck);
			return runGuardQueue(guards);
		}).then(() => {
			if (__VUE_OPTIONS_API__) to.matched.forEach((record) => record.enterCallbacks = {});
			guards = extractComponentsGuards(enteringRecords, "beforeRouteEnter", to, from, runWithContext);
			guards.push(canceledNavigationCheck);
			return runGuardQueue(guards);
		}).then(() => {
			guards = [];
			for (const guard of beforeResolveGuards.list()) guards.push(guardToPromiseFn(guard, to, from));
			guards.push(canceledNavigationCheck);
			return runGuardQueue(guards);
		}).catch((err) => isNavigationFailure(err, 8) ? err : Promise.reject(err));
	}
	function triggerAfterEach(to, from, failure) {
		afterGuards.list().forEach((guard) => runWithContext(() => guard(to, from, failure)));
	}
	/**
	* - Cleans up any navigation guards
	* - Changes the url if necessary
	* - Calls the scrollBehavior
	*/
	function finalizeNavigation(toLocation, from, isPush, replace, data) {
		const error = checkCanceledNavigation(toLocation, from);
		if (error) return error;
		const isFirstNavigation = from === START_LOCATION_NORMALIZED;
		const savedPosition = isBrowser && (isFirstNavigation || !isPush) && getSavedScrollPosition(toLocation.fullPath);
		if (isPush) {
			if (replace || isFirstNavigation) routerHistory.replace(toLocation.fullPath, data);
			else routerHistory.push(toLocation.fullPath, data);
		}
		currentRoute.value = toLocation;
		handleScroll(toLocation, from, savedPosition);
		markAsReady();
	}
	let removeHistoryListener;
	function setupListeners() {
		if (removeHistoryListener) return;
		removeHistoryListener = routerHistory.listen((to, _from, info) => {
			if (!router.listening) return;
			const toLocation = resolve(to);
			const shouldRedirect = handleRedirectRecord(toLocation, router.currentRoute.value);
			if (shouldRedirect) {
				pushWithRedirect(assign(resolve(shouldRedirect), { force: true }), true, toLocation).catch(noop);
				return;
			}
			pendingLocation = toLocation;
			const from = currentRoute.value;
			if (isBrowser && info.delta) saveScrollPosition(from.fullPath, info.delta);
			navigate(toLocation, from).catch((error) => {
				if (isNavigationFailure(error, 12)) return error;
				if (isNavigationFailure(error, 2)) {
					pushWithRedirect(assign(resolve(error.to, isAbsoluteLocation(error.to) ? void 0 : toLocation), { force: true }), void 0, toLocation).then((failure) => {
						if (isNavigationFailure(failure, 20) && !info.delta && info.type === "pop") routerHistory.go(-1, false);
					}).catch(noop);
					return Promise.reject();
				}
				if (info.delta) routerHistory.go(-info.delta, false);
				return triggerError(error, toLocation, from);
			}).then((failure) => {
				failure = failure || finalizeNavigation(toLocation, from, false);
				if (failure) {
					if (info.delta && !isNavigationFailure(failure, 8)) routerHistory.go(-info.delta, false);
					else if (info.type === "pop" && isNavigationFailure(failure, 20)) routerHistory.go(-1, false);
				}
				triggerAfterEach(toLocation, from, failure);
			}).catch(noop);
		});
	}
	let readyHandlers = useCallbacks();
	let errorListeners = useCallbacks();
	let ready;
	/**
	* Trigger errorListeners added via onError and throws the error as well
	*
	* @param error - error to throw
	* @param to - location we were navigating to when the error happened
	* @param from - location we were navigating from when the error happened
	* @returns the error as a rejected promise
	*/
	function triggerError(error, to, from) {
		markAsReady(error);
		const list = errorListeners.list();
		if (list.length) list.forEach((handler) => handler(error, to, from));
		else {
			if (process.env.NODE_ENV !== "production") warn$1("uncaught error during route navigation:");
			console.error(error);
		}
		return Promise.reject(error);
	}
	function isReady() {
		if (ready && currentRoute.value !== START_LOCATION_NORMALIZED) return Promise.resolve();
		return new Promise((resolve, reject) => {
			readyHandlers.add([resolve, reject]);
		});
	}
	function markAsReady(err) {
		if (!ready) {
			ready = !err;
			setupListeners();
			readyHandlers.list().forEach(([resolve, reject]) => err ? reject(err) : resolve());
			readyHandlers.reset();
		}
		return err;
	}
	function handleScroll(to, from, savedPosition) {
		const { scrollBehavior } = options;
		if (!isBrowser || !scrollBehavior) return Promise.resolve();
		return nextTick().then(() => scrollBehavior(to, from, savedPosition || null)).then((position) => to === currentRoute.value && position && scrollToPosition(position)).catch((err) => to === currentRoute.value && triggerError(err, to, from));
	}
	const go = (delta) => routerHistory.go(delta);
	let started;
	const installedApps = /* @__PURE__ */ new Set();
	const router = {
		currentRoute,
		listening: true,
		hasRoute: (name) => !!resolver.getRoute(name),
		getRoutes: () => resolver.getRoutes(),
		resolve,
		options,
		push,
		replace,
		go,
		back: () => go(-1),
		forward: () => go(1),
		beforeEach: beforeGuards.add,
		beforeResolve: beforeResolveGuards.add,
		afterEach: afterGuards.add,
		onError: errorListeners.add,
		isReady,
		install(app) {
			app.config.globalProperties.$router = router;
			Object.defineProperty(app.config.globalProperties, "$route", {
				enumerable: true,
				get: () => unref(currentRoute)
			});
			if (isBrowser && !started && currentRoute.value === START_LOCATION_NORMALIZED) {
				started = true;
				push(routerHistory.location).catch((err) => {
					if (process.env.NODE_ENV !== "production") warn$1("Unexpected error on initial navigation:", err);
				});
			}
			app.provide(routerKey, router);
			app.provide(routeLocationKey, createReactiveRoute(currentRoute));
			app.provide(routerViewLocationKey, currentRoute);
			installedApps.add(app);
			app.onUnmount(() => {
				installedApps.delete(app);
				if (installedApps.size < 1) {
					pendingLocation = START_LOCATION_NORMALIZED;
					removeHistoryListener && removeHistoryListener();
					removeHistoryListener = null;
					currentRoute.value = START_LOCATION_NORMALIZED;
					started = false;
					ready = false;
				}
			});
			if ((process.env.NODE_ENV !== "production" || __VUE_PROD_DEVTOOLS__) && isBrowser) addDevtools(app, router, resolver);
		}
	};
	function runGuardQueue(guards) {
		return guards.reduce((promise, guard) => promise.then(() => runWithContext(guard)), Promise.resolve());
	}
	if (process.env.NODE_ENV !== "production") router._hmrReplaceResolver = (newResolver) => {
		resolver = newResolver;
	};
	return router;
}
/**
* Merge meta fields of an array of records
*
* @param matched - array of matched records
*/
function mergeMetaFields(matched) {
	return assign({}, ...matched.map((r) => r.meta));
}
// src/experimental/on-route-rendered.ts
function onRouteRenderedClient(callback) {
	let callbacks = inject(routerViewOnRouteRenderedKey, null);
	if (!callbacks) {
		callbacks = /* @__PURE__ */ new Set();
		const router = useRouter();
		onUnmounted(router.afterEach((to, from, failure) => {
			if (!failure) for (const registeredCallback of callbacks) registeredCallback(to, from);
		}));
	}
	const add = () => callbacks.add(callback);
	const remove = () => callbacks.delete(callback);
	add();
	onActivated(add);
	onDeactivated(remove);
	onUnmounted(remove);
}
/**
* Calls `callback` after each successful navigation. Within a `<RouterView>`,
* it is called once the closest ancestor `<RouterView>` displays the new
* route: after the page mounts or updates, after `<Suspense>` resolves, and
* after an out-in `<Transition>` enters. Outside of any `<RouterView>`, it is
* called in `router.afterEach()`, before the new route renders. It is not
* called for navigations that finished before it was registered (e.g. the
* initial navigation when the app is mounted after `router.isReady()`).
*
* Must be called in `setup()`. The callback is removed when the component
* unmounts and paused while it is deactivated by `<KeepAlive>`. Does nothing
* during SSR.
*
* Within a `<RouterView>` whose route component is memoized with `v-memo`
* (e.g. `<component :is="Component" v-memo="[route.path]" />`), it is not
* called for navigations that keep the memo values (e.g. query or hash
* changes).
*
* @param callback - called with the displayed route and the previously
* displayed one
*/
const onRouteRendered = typeof document === "undefined" ? noop : onRouteRenderedClient;
// src/experimental/scroll-restoration.ts
/**
* Captures the current window scroll position for default scroll restoration.
*
* @returns the saved entry or `null` if the browser handles scroll restoration
* itself (`history.scrollRestoration !== 'manual'`)
*
* @see {@link ScrollRestoration}
*/
const SCROLL_RESTORATION_CAPTURE_DEFAULT = () => history.scrollRestoration === "manual" ? { default: {
	left: window.scrollX,
	top: window.scrollY
} } : null;
/**
* Restores the saved window position, scrolls to the route hash target, or
* scrolls to the top when there is no saved position or hash target.
*
* @see {@link ScrollRestoration}
*/
function SCROLL_RESTORATION_RESTORE_DEFAULT(entry, to) {
	const position = entry?.default;
	let options = position || {
		left: 0,
		top: 0
	};
	let element;
	if (position?.el) {
		const { el } = position;
		element = el.startsWith("#") ? document.getElementById(el.slice(1)) : void 0;
		/**
		* `id`s can accept pretty much any characters, including CSS combinators
		* like `>` or `~`. It's still possible to retrieve elements using
		* `document.getElementById('~')` but it needs to be escaped when using
		* `document.querySelector('#\\~')` for it to be valid. The only
		* requirements for `id`s are them to be unique on the page and to not be
		* empty (`id=""`). Because of that, when passing an id selector, it should
		* be properly escaped for it to work with `querySelector`. We could check
		* for the id selector to be simple (no CSS combinators `+ >~`) but that
		* would make things inconsistent since they are valid characters for an
		* `id` but would need to be escaped when using `querySelector`, breaking
		* their usage and ending up in no selector returned. Selectors need to be
		* escaped:
		*
		* - `#1-thing` becomes `#\31 -thing`
		* - `#with~symbols` becomes `#with\\~symbols`
		*
		* - More information about  the topic can be found at
		*   https://mathiasbynens.be/notes/html5-id-class.
		* - Practical example: https://mathiasbynens.be/demo/html5-id
		*/
		if (process.env.NODE_ENV !== "production" && !element) try {
			const foundEl = document.querySelector(el);
			if (el.startsWith("#") && foundEl) {
				diagnostics.VUE_ROUTER_R0040({ el });
				return;
			}
		} catch {
			diagnostics.VUE_ROUTER_R0041({ el });
			return;
		}
		element ??= document.querySelector(el);
		if (!element) {
			process.env.NODE_ENV !== "production" && diagnostics.VUE_ROUTER_R0042({ el });
			return;
		}
	} else if (!position && to?.hash) element = document.getElementById(to.hash.slice(1));
	if (element) {
		const docRect = document.documentElement.getBoundingClientRect();
		const elRect = element.getBoundingClientRect();
		options = {
			behavior: position?.behavior,
			left: elRect.left - docRect.left - (position?.left || 0),
			top: elRect.top - docRect.top - (position?.top || 0)
		};
	}
	window.scrollTo(options);
}
/**
* Captures after successful navigation, on pagehide, and when the document becomes hidden.
* The signal removes all listeners when the app is unmounted.
*
* @see {@link ScrollRestorationPluginOptions.setupListeners}
*/
function SCROLL_RESTORATION_SETUP_LISTENERS_DEFAULT(capture, signal, router) {
	let browserScrolled = false;
	window.addEventListener("popstate", (e) => browserScrolled = !e.state, {
		capture: true,
		signal
	});
	document.addEventListener("click", () => capture(), {
		capture: true,
		signal
	});
	const removeAfterEach = router.afterEach((to, from, failure) => {
		if (!failure) {
			if (browserScrolled) capture(to);
			else if (from !== START_LOCATION_NORMALIZED) capture(from);
		}
		browserScrolled = false;
	});
	signal.addEventListener("abort", removeAfterEach);
	window.addEventListener("pagehide", () => capture(), { signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") capture();
	}, { signal });
}
const SCROLL_RESTORATION_REGISTRATIONS = Symbol();
const SCROLL_RESTORATION_PLUGIN_OPTIONS_DEFAULTS = {
	storageKeyPrefix: "vue:scroll:",
	key: (to) => to.path + to.hash,
	manual: false,
	setupListeners: SCROLL_RESTORATION_SETUP_LISTENERS_DEFAULT
};
const SCROLL_RESTORATION_OPTIONS_KEY = Symbol();
/**
* Enables component-owned scroll restoration backed by `sessionStorage`.
* Sets `history.scrollRestoration` to `manual` when `document` is defined, is
* a noop otherwise (SSR).
*
* Must be installed before the router, and the router must be passed in the options.
*
* ```ts
* app.use(ScrollRestoration, {
*   router,
*   capture: SCROLL_RESTORATION_CAPTURE_DEFAULT,
*   restore: SCROLL_RESTORATION_RESTORE_DEFAULT,
* })
* app.use(router)
* ```
*/
const ScrollRestoration = typeof document === "undefined" ? noop : ScrollRestorationClient;
let devTrackedCapturedOptions;
function ScrollRestorationClient(app, options) {
	const optionsWithDefaults = {
		...SCROLL_RESTORATION_PLUGIN_OPTIONS_DEFAULTS,
		...options
	};
	const { storageKeyPrefix, router } = optionsWithDefaults;
	app.provide(SCROLL_RESTORATION_OPTIONS_KEY, optionsWithDefaults);
	const registrations = /* @__PURE__ */ new Map();
	history.scrollRestoration = "manual";
	const listenersController = new AbortController();
	window.addEventListener("popstate", (e) => e.state || (history.scrollRestoration = "manual"), { signal: listenersController.signal });
	function isActive(registration, route, capturing) {
		const owner = registrations.get(registration);
		if (!owner?.[0]) return false;
		const key = toValueWithArgs(registration.key, route);
		for (let [other, parent] of registrations) if ((!capturing || parent[0]) && toValueWithArgs(other.key, route) === key) {
			while (parent = parent[2]) if (parent[1] === owner[1]) return false;
		}
		return true;
	}
	function restoreScroll({ restore, key }, to = router.currentRoute.value) {
		let entry;
		let value;
		try {
			entry = (value = sessionStorage[storageKeyPrefix + toValueWithArgs(key, to)]) && JSON.parse(value);
		} catch {}
		restore(entry, to);
	}
	app.provide(SCROLL_RESTORATION_REGISTRATIONS, [
		registrations,
		restoreScroll,
		isActive
	]);
	function capture(route = router.currentRoute.value) {
		if (process.env.NODE_ENV !== "production") devTrackedCapturedOptions = /* @__PURE__ */ new Map();
		for (const registration of registrations.keys()) {
			if (!isActive(registration, route, true)) continue;
			const key = storageKeyPrefix + toValueWithArgs(registration.key, route);
			if (process.env.NODE_ENV !== "production") {
				const other = devTrackedCapturedOptions.get(key);
				if (other && (other.capture !== registration.capture || other.restore !== registration.restore)) diagnostics.VUE_ROUTER_R0043({ key: key.slice(storageKeyPrefix.length) });
				devTrackedCapturedOptions.set(key, registration);
			}
			const entry = registration.capture();
			try {
				if (entry) sessionStorage[key] = JSON.stringify(entry);
				else delete sessionStorage[key];
			} catch {}
		}
	}
	const removeAfterEach = router.afterEach((to, _from, failure) => {
		if (to.hash && isNavigationFailure(failure, 16)) {
			for (const registration of registrations.keys()) if (!toValue(registration.manual) && isActive(registration, to)) registration.restore(null, to);
		}
	});
	optionsWithDefaults.setupListeners(capture, listenersController.signal, router);
	app.onUnmount(() => {
		listenersController.abort();
		removeAfterEach();
	});
}
/**
* Registers scroll capture and restoration for the current component.
*
* @returns a `scroll` function that manually restores the saved entry
*/
const useScrollRestoration = typeof document === "undefined" ? useScrollRestorationSSR : useScrollRestorationClient;
function useScrollRestorationSSR() {
	return { scroll: noop };
}
function useScrollRestorationClient(options) {
	if (process.env.NODE_ENV !== "production" && !inject(SCROLL_RESTORATION_REGISTRATIONS, null)) throw diagnostics.VUE_ROUTER_R0044();
	const [registrations, restore, isActive, parent] = inject(SCROLL_RESTORATION_REGISTRATIONS);
	const optionsWithDefaults = {
		...inject(SCROLL_RESTORATION_OPTIONS_KEY),
		...options
	};
	const owner = [
		false,
		getCurrentScope(),
		parent
	];
	onMounted(() => owner[0] = true);
	provide(SCROLL_RESTORATION_REGISTRATIONS, [
		registrations,
		restore,
		isActive,
		owner
	]);
	const add = () => registrations.set(optionsWithDefaults, owner);
	const remove = () => registrations.delete(optionsWithDefaults);
	add();
	onActivated(add);
	onDeactivated(remove);
	onScopeDispose(remove);
	onRouteRendered((to) => {
		if (!toValue(optionsWithDefaults.manual) && isActive(optionsWithDefaults, to)) restore(optionsWithDefaults, to);
	});
	return { scroll: () => restore(optionsWithDefaults) };
}
// src/experimental/encoding.ts
const PERCENT_RE = /%/g;
const ENC_PERCENT_RE = /%25/g;
const ENC_CARET_RE = /%5E/g;
const ENC_CURLY_OPEN_RE = /%7B/g;
const ENC_CURLY_CLOSE_RE = /%7D/g;
/**
* Encode characters that need to be encoded on the hash section of the URL.
* Like setting `url.hash`: existing percent encoded sequences and lone `%` are
* kept as they are, which makes this function idempotent and never decoding.
*
* @param text - string to encode
* @returns encoded string
*/
function encodeHash(text) {
	return commonEncode(text).replace(ENC_CURLY_OPEN_RE, "{").replace(ENC_CURLY_CLOSE_RE, "}").replace(ENC_CARET_RE, "^").replace(ENC_PERCENT_RE, "%");
}
// src/experimental/query.ts
/**
* Transforms a queryString into a {@link LocationQuery} object. Accept both, a
* version with the leading `?` and without. Uses `Object.create(null)` so the
* returned object cannot be exploited via prototype pollution.
*
* @internal
*
* @param search - search string to parse
* @returns a query object
*/
function experimental_parseQuery(search) {
	const query = Object.create(null);
	if (search === "" || search === "?") return query;
	const searchParams = (search[0] === "?" ? search.slice(1) : search).split("&");
	for (let i = 0; i < searchParams.length; ++i) {
		const searchParam = searchParams[i].replace(PLUS_RE, " ");
		const eqPos = searchParam.indexOf("=");
		const key = decode(eqPos < 0 ? searchParam : searchParam.slice(0, eqPos));
		const value = eqPos < 0 ? null : decode(searchParam.slice(eqPos + 1));
		query[key] ??= [];
		query[key].push(value);
	}
	return query;
}
/**
* Transforms a {@link LocationQueryRaw} into a {@link LocationQuery} by casting
* numbers into strings, wrapping non array values in an array, removing keys
* with an undefined value or an empty array and replacing undefined with null in arrays. Uses `Object.create(null)` so the returned
* object cannot be exploited via prototype pollution.
*
* FIXME: remove once only arrays are accepted in {@link LocationQueryRaw}.
* Normalization will then only cast numbers and remove undefined or empty array keys.
*
* @param query - query object to normalize
* @returns a normalized query object
*/
function experimental_normalizeQuery(query) {
	const normalizedQuery = Object.create(null);
	for (const key in query) {
		const value = query[key];
		if (value !== void 0 && (!isArray(value) || value.length > 0)) normalizedQuery[key] = (isArray(value) ? value : [value]).map((v) => v == null ? null : "" + v);
	}
	return normalizedQuery;
}
/**
* Warns about raw query values that are not arrays. Dev only.
* FIXME: remove with the non array normalization in
* {@link experimental_normalizeQuery}.
*
* @param query - raw query passed by the user
*/
function warnNonArrayQueryValues(query) {
	for (const key in query) {
		const value = query[key];
		if (value !== void 0 && !isArray(value)) diagnostics.VUE_ROUTER_D0002({
			key,
			value: JSON.stringify(value)
		});
	}
}
// src/experimental/location.ts
/**
* Transforms an already encoded URI into a normalized history location. Use it
* when the location comes from the browser (e.g. `location.pathname`), it is
* faster than {@link experimental_parseURL}. Same behavior as the legacy
* `parseURL` but uses `Object.create(null)` for the query object so it cannot
* be exploited via prototype pollution. Unlike the legacy one, `hash` is not
* decoded.
*
* @internal no semver guarantee
* @param parseQuery - receives the search without the leading `?`
* @param location - encoded URI to normalize
* @param currentLocation - current absolute location. Allows resolving relative
* paths. Must start with `/`. Defaults to `/`
* @returns a normalized history location
*/
function parseEncodedURL(parseQuery, location, currentLocation = "/") {
	let path, query = Object.create(null), searchString = "", hash = "";
	const hashPos = location.indexOf("#");
	let searchPos = location.indexOf("?");
	searchPos = hashPos >= 0 && searchPos > hashPos ? -1 : searchPos;
	if (searchPos >= 0) {
		path = location.slice(0, searchPos);
		searchString = location.slice(searchPos, hashPos > 0 ? hashPos : location.length);
		query = parseQuery(searchString.slice(1));
	}
	if (hashPos >= 0) {
		path ??= location.slice(0, hashPos);
		hash = location.slice(hashPos, location.length);
	}
	path = resolveRelativePath(path ?? location, currentLocation);
	return {
		fullPath: path + searchString + hash,
		path,
		query,
		hash
	};
}
const ORIGIN = "http://t";
/**
* Transforms a URI into a normalized history location. The URI is normalized
* with `new URL()`, like a browser does: characters that need it are percent
* encoded, existing percent encoded sequences are kept, and `.` and `..`
* segments are resolved. Slower than {@link parseEncodedURL}.
*
* @internal no semver guarantee
* @param parseQuery - receives the search with its leading `?` or `''`
* @param location - URI to normalize
* @param currentLocation - current absolute location. Allows resolving relative
* paths. Must start with `/`. Defaults to `/`
* @returns a normalized history location
*/
function experimental_parseURL(parseQuery, location, currentLocation = "/") {
	const isAbsolute = isAbsolutePath(location);
	if (process.env.NODE_ENV !== "production" && !isAbsolute && !isAbsolutePath(currentLocation)) {
		diagnostics.VUE_ROUTER_R0070({
			to: location,
			from: currentLocation
		});
		currentLocation = "/";
	}
	const { pathname, search, hash, href } = new URL(isAbsolute ? ORIGIN + location : !location || location[0] === "?" || location[0] === "#" ? location : "./" + location, ORIGIN + currentLocation);
	const rest = href.slice(8 + pathname.length + search.length);
	return {
		fullPath: (pathname + search.replace(ENC_SPACE_RE, "+") + rest).replace(BACKSLASH_RE, "%5C"),
		path: pathname,
		query: parseQuery(search),
		hash: (hash || (href.endsWith("#") ? "#" : "")).replace(BACKSLASH_RE, "%5C")
	};
}
/**
* Stringifies a URL from its parts. The `hash` must already be encoded (as
* returned by `encodeHash` or read from a URL), it is appended as is.
*
* @internal no semver guarantee
* @param stringifyQuery - function to stringify the query object
* @param path - path section of the URL
* @param query - normalized query object
* @param hash - encoded hash section of the URL, with its leading `#`
* @returns the URL string
*/
function experimental_stringifyURL(stringifyQuery, path, query, hash = "") {
	const searchText = stringifyQuery(query);
	return path + (searchText && "?") + searchText + hash;
}
// src/warning.ts
function warn(msg) {
	const args = Array.from(arguments).slice(1);
	console.warn.apply(console, ["[Vue Router warn]: " + msg].concat(args));
}
// src/experimental/route-resolver/matchers/errors.ts
/**
* Thrown by param parsers when a value doesn't match. It does not extend
* `Error` on purpose: creating a stack trace for every miss is slow.
*
* @internal
*/
var MatchMiss = class {
	message;
	constructor(message) {
		this.message = message;
	}
};
/**
* Helper to throw a {@link MatchMiss} from a param parser `get()`. Matchers
* (`match()` of path, query, and hash) return `null` instead, which is faster.
* @param args - Arguments to pass to the `MatchMiss` constructor.
*
* @example
* ```ts
* miss()
* // in a number param parser
* miss('Number must be finite')
* ```
*/
const miss = (...args) => {
	throw new MatchMiss(...args);
};
// src/experimental/route-resolver/resolver-fixed.ts
/**
* Build the `matched` array of a record that includes all parent records from the root to the current one.
*/
function buildMatched(record) {
	const matched = [];
	let node = record;
	while (node) {
		matched.unshift(node);
		node = node.parent;
	}
	return matched;
}
/**
* Creates a fixed resolver that must have all records defined at creation
* time.
*
* @template TRecord - extended type of the records
* @param {TRecord[]} records - Ordered array of records that will be used to resolve routes
* @returns a resolver that can be passed to the router
*/
function createFixedResolver(records) {
	const recordMap = /* @__PURE__ */ new Map();
	for (const record of records) if (!record.aliasOf) recordMap.set(record.name, record);
	/**
	* Matches the url against the record. Returns `null` if any matcher misses
	* or throws (e.g. a param parser calling `miss()`).
	*/
	function validateMatch(record, url) {
		try {
			const pathParams = record.path.match(url.path);
			if (!pathParams) return null;
			const hashParams = record.hash?.match(url.hash);
			if (hashParams === null) return null;
			const matched = buildMatched(record);
			const queryParams = {};
			for (const matchedRecord of matched) for (const query of matchedRecord.query || []) {
				const params = query.match(url.query);
				if (!params) return null;
				assign(queryParams, params);
			}
			return [matched, {
				...pathParams,
				...queryParams,
				...hashParams
			}];
		} catch (error) {
			if (process.env.NODE_ENV !== "production" && !(error instanceof MatchMiss)) diagnostics.VUE_ROUTER_R0126({
				name: String(record.name),
				path: url.path,
				cause: error
			});
			return null;
		}
	}
	function resolve(...[to, currentLocation]) {
		if (process.env.NODE_ENV !== "production" && typeof to === "object") warnNonArrayQueryValues(to.query);
		if (typeof to === "object" && (to.name || to.path == null)) {
			if (process.env.NODE_ENV !== "production" && to.name == null && !(currentLocation && recordMap.has(currentLocation.name))) {
				diagnostics.VUE_ROUTER_R0129({ location: to });
				const query = experimental_normalizeQuery(to.query);
				const hash = encodeHash(to.hash ?? "");
				const path = to.path ?? "/";
				return {
					...to,
					...NO_MATCH_LOCATION,
					fullPath: experimental_stringifyURL(stringifyQuery, path, query, hash),
					path,
					query,
					hash
				};
			}
			const name = to.name ?? currentLocation.name;
			const record = to.name ? recordMap.get(name) : currentLocation.matched.at(-1);
			if (process.env.NODE_ENV !== "production") {
				if (!record || !name) throw new Error(`Record "${String(name)}" not found`);
				if (typeof to === "object" && to.hash && !to.hash.startsWith("#")) warn(`A "hash" should always start with the character "#". Replace "${to.hash}" with "#${to.hash}".`);
			}
			let params = {
				...currentLocation?.params,
				...to.params
			};
			const path = record.path.build(params);
			const hash = encodeHash(record.hash?.build(params) ?? to.hash ?? currentLocation?.hash ?? "");
			let matched = buildMatched(record);
			const query = experimental_normalizeQuery(assign({
				...currentLocation?.query,
				...to.query
			}, ...matched.flatMap((record) => record.query?.map((query) => query.build(params)))));
			if (process.env.NODE_ENV !== "production") {
				const toQuery = experimental_normalizeQuery(to.query);
				for (const key in toQuery) {
					const value = query[key];
					if (value?.length !== toQuery[key].length || toQuery[key].some((v, i) => v !== value[i])) diagnostics.VUE_ROUTER_R0123({ key });
				}
			}
			const url = {
				...to,
				fullPath: experimental_stringifyURL(stringifyQuery, path, query, hash),
				path,
				hash,
				query
			};
			const validated = validateMatch(record, url);
			if (!validated) {
				if (process.env.NODE_ENV !== "production") diagnostics.VUE_ROUTER_R0125({ name: String(name) });
				miss();
			}
			[matched, params] = validated;
			return {
				...url,
				name,
				matched,
				params
			};
		} else {
			let url;
			if (typeof to === "string") url = experimental_parseURL(experimental_parseQuery, to, currentLocation?.path);
			else {
				const query = experimental_normalizeQuery(to.query);
				const path = resolveRelativePath(to.path, currentLocation?.path || "/");
				const hash = encodeHash(to.hash || "");
				url = {
					...to,
					fullPath: experimental_stringifyURL(stringifyQuery, path, query, hash),
					path,
					query,
					hash
				};
			}
			let record;
			let validated;
			for (record of records) if (validated = validateMatch(record, url)) break;
			if (!validated) return {
				...url,
				...NO_MATCH_LOCATION
			};
			return {
				...url,
				name: record.name,
				params: validated[1],
				matched: validated[0]
			};
		}
	}
	return {
		resolve,
		getRoutes: () => records,
		getRoute: (name) => recordMap.get(name)
	};
}
// src/experimental/route-resolver/matchers/matcher-pattern.ts
/**
* Allows matching a static path.
*
* @example
* ```ts
* const matcher = new MatcherPatternPathStatic('/team')
* matcher.match('/team') // {}
* matcher.match('/team/123') // null
* matcher.build() // '/team'
* ```
*
* @param path - path to match
* @param caseInsensitive - match the path case insensitively
* @param trailingSlash - `false` matches `path` exactly, `null` matches with or
* without a trailing slash. To require one, end `path` with `/`
*/
var MatcherPatternPathStatic = class {
	path;
	trailingSlash;
	constructor(path, caseInsensitive, trailingSlash = false) {
		this.path = path;
		this.trailingSlash = trailingSlash;
		this.i = caseInsensitive;
		this._path = this.n(path);
	}
	/**
	* Normalizes a path to compare it with {@link _path}.
	*/
	n(path) {
		path = this.i ? path.toLowerCase() : path;
		return this.trailingSlash === null ? removeTrailingSlash(path) : path;
	}
	match(path) {
		return this.n(path) === this._path ? {} : null;
	}
	build() {
		return this.path;
	}
};
/**
* Regex to remove trailing slashes from a path.
*
* @internal
*/
const TRAILING_SLASHES_RE = /\/*$/;
/**
* Handles the `path` part of a URL with dynamic parameters.
*/
var MatcherPatternPathDynamic = class {
	re;
	params;
	pathParts;
	trailingSlash;
	/**
	* Cached keys of the {@link params} object.
	*/
	paramsKeys;
	/**
	* Creates a new dynamic path matcher.
	*
	* @param re - regex to match the path against
	* @param params - object of param parsers as {@link MatcherPatternPathDynamic_ParamOptions}
	* @param pathParts - array of path parts, where strings are static parts, 1 are regular params, and 0 are splat params (not encode slash)
	* @param trailingSlash - whether the path should end with a trailing slash, null means "do not care" (e.g. trailing splat params)
	*/
	constructor(re, params, pathParts, trailingSlash = false) {
		this.re = re;
		this.params = params;
		this.pathParts = pathParts;
		this.trailingSlash = trailingSlash;
		this.paramsKeys = Object.keys(this.params);
	}
	match(path) {
		if (this.trailingSlash != null && path !== "/" && this.trailingSlash === !path.endsWith("/")) return null;
		const match = path.match(this.re);
		if (!match) return null;
		const params = {};
		for (var i = 0; i < this.paramsKeys.length; i++) {
			var paramName = this.paramsKeys[i];
			var [parser, repeatable] = this.params[paramName];
			var currentMatch = match[i + 1] ?? null;
			var value = repeatable ? (currentMatch?.split("/") || []).map(decode) : decode(currentMatch);
			params[paramName] = (parser?.get || identityFn)(value);
		}
		if (process.env.NODE_ENV !== "production" && Object.keys(params).length !== Object.keys(this.params).length) warn(`Regexp matched ${match.length} params, but ${i} params are defined. Found when matching "${path}" against ${String(this.re)}`);
		return params;
	}
	build(params) {
		let paramIndex = 0;
		let paramName;
		let parser;
		let repeatable;
		let optional;
		let value;
		const path = "/" + this.pathParts.map((part) => (Array.isArray(part) ? part : [part]).map((subPart) => {
			if (typeof subPart === "string") return subPart;
			paramName = this.paramsKeys[paramIndex++];
			[parser, repeatable, optional] = this.params[paramName];
			value = (parser?.set || identityFn)(params[paramName]);
			if (process.env.NODE_ENV !== "production" && optional && Object.hasOwn(params, paramName)) warnLegacyOptionalParam(String(paramName), params[paramName], value);
			if (process.env.NODE_ENV !== "production" && repeatable && value && !Array.isArray(value)) diagnostics.VUE_ROUTER_R0106({ name: String(paramName) });
			if (Array.isArray(value) && !value.length && !optional) {
				if (process.env.NODE_ENV !== "production" && this.params[paramName][1]) diagnostics.VUE_ROUTER_R0124({ param: String(paramName) });
				miss();
			}
			return Array.isArray(value) ? value.map(encodeParam).join("/") : (subPart ? encodeParam : encodePath)(value);
		}).join("")).filter(identityFn).join("/");
		/**
		* If the last part of the path is a splat param and its value is empty, it gets
		* filtered out, resulting in a path that doesn't end with a `/` and doesn't even match
		* with the original splat path: e.g. /teams/[...pathMatch] does not match /teams, so it makes
		* no sense to build a path it cannot match.
		*/
		return this.trailingSlash == null ? path + (!value && !this.re.test(path) ? "/" : "") : path.replace(TRAILING_SLASHES_RE, this.trailingSlash ? "/" : "") || "/";
	}
};
/**
* Warns about a usage that is no longer supported: using undefined or an empty
* string for an optional param. Instead just use null
*/
function warnLegacyOptionalParam(param, raw, value) {
	if ((raw === void 0 || raw === "") && (value == null || value === "" || Array.isArray(value) && !value.length)) diagnostics.VUE_ROUTER_R0122({
		param,
		value: raw === void 0 ? "undefined" : "an empty string"
	});
}
// src/experimental/route-resolver/matchers/matcher-pattern-hash.ts
/**
* Reads and writes one param using the hash content, without its leading `#`.
*/
var MatcherPatternHashParam = class {
	paramName;
	parser;
	defaultValue;
	required;
	constructor(paramName, parser = {}, defaultValue, required) {
		this.paramName = paramName;
		this.parser = parser;
		this.defaultValue = defaultValue;
		this.required = required;
	}
	match(hash) {
		let value;
		if (hash) {
			const content = decode(hash.slice(1));
			try {
				value = this.parser.get ? this.parser.get(content) : content;
			} catch (error) {
				if (this.required && this.defaultValue === void 0) throw error;
			}
		}
		if (value === void 0) {
			if (this.defaultValue !== void 0) value = toValue(this.defaultValue);
			else if (this.required) return null;
		}
		return { [this.paramName]: value };
	}
	build(params) {
		const value = params[this.paramName];
		if (value == null) return "";
		const content = this.parser.set ? this.parser.set(value) : String(value);
		return content == null ? "" : "#" + String(content).replace(PERCENT_RE, "%25");
	}
};
// src/experimental/route-resolver/matchers/param-parsers/define-param-parser.ts
/**
* Default parser for params that will keep values as is, and will use `String()`
*/
const PARAM_PARSER_DEFAULTS = {
	get: (value) => value ?? null,
	set: (value) => value == null ? null : Array.isArray(value) ? value.map((v) => v == null ? null : String(v)) : String(value)
};
/**
* Defines a param parser that works with any kind of param (path, repeatable,
* optional, query, hash, ...) but requires the user to handle all cases in the
* get and set functions (nullish, undefined, arrays, etc). This allows you to
* have full control over the parsing logic, but it also means that you need to
* handle all edge cases yourself. If possible, prefer using {@see defineParamParser}
* which provides a more structured way to handle these
* cases and automatically handles arrays and nullish values.
*
* @example
*
* Here is an example that allows arbitrary numbers (NaN values are filtered
* out). It supports repeatable params, so it can be used both as a path param
* parser and a query param parser.
*
* ```ts
* export const parser = defineParamParserRaw<number>({
*   get: value => {
*     if (value == null) return null
*     if (Array.isArray(value)) {
*       return value
*         .filter(v => v != null)
*         .map(Number)
*         .filter(v => !Number.isNaN(v))
*     }
*
*     return Number.isNaN(Number(value))
*       ? miss(`"${value}" is not a valid number`)
*       : Number(value)
*   },
*
*   set: value =>
*     Array.isArray(value)
*       ? value.map(String)
*       : value == null
*         ? null
*         : String(value),
* })
* ```
*
* @see {@link defineParamParser}
*/
/*! #__NO_SIDE_EFFECTS__ */
function defineParamParserRaw(parser) {
	return parser;
}
/**
* Defines a parser for the hash content, without the leading `#`.
* A bare `#` passes an empty string; a missing hash skips the getter.
* The setter returns the content; the matcher adds the leading `#`.
* Unlike {@link defineParamParser}, this does not wrap arrays or nullish values.
*/
const defineHashParamParser = defineParamParserRaw;
/**
* Defines a param parser that transforms strings to another type. Handles
* optional and repeatable params:
*
* - Optional params: become `null` if the value is nullish
* - Repeatable params: the value becomes an array of the parsed type, and nullish values are filtered out
*
* @example
*
* Here is an example that allows arbitrary valid numbers (NaN values are
* filtered out). It can be used in both, path, and query params.
*
* ```ts
* import { defineParamParser, miss } from 'vue-router/experimental'
*
* export const parser = defineParamParser<number>({
*   get: value => {
*     const num = Number(value)
*     if (Number.isNaN(num)) {
*       miss(`"${value}" is not a valid number`)
*     }
*     return num
*   },
*
*   set: value => String(value),
* })
* ```
*
* @see {@link defineParamParserRaw}
*/
function defineParamParser(parser) {
	return {
		get: (value) => value == null ? null : Array.isArray(value) ? value.filter((v) => v != null).map(parser.get) : parser.get(value),
		set: (value) => value == null ? value : Array.isArray(value) ? value.map(parser.set) : parser.set(value)
	};
}
// src/experimental/route-resolver/matchers/param-parsers/booleans.ts
const PARAM_BOOLEAN_SINGLE = {
	get: (value) => {
		if (value === void 0) return void 0;
		if (value == null) return true;
		const lowercaseValue = value.toLowerCase();
		if (lowercaseValue === "true") return true;
		if (lowercaseValue === "false") return false;
		miss();
	},
	set: (value) => value == null ? value : String(value)
};
const PARAM_BOOLEAN_REPEATABLE = {
	get: (value) => value.map((v) => {
		const result = PARAM_BOOLEAN_SINGLE.get(v);
		return result === void 0 ? false : result;
	}),
	set: (value) => value.map((v) => PARAM_BOOLEAN_SINGLE.set(v))
};
/**
* Native Param parser for booleans.
*
* @internal
*/
const PARAM_PARSER_BOOL = {
	get: (value) => Array.isArray(value) ? PARAM_BOOLEAN_REPEATABLE.get(value) : PARAM_BOOLEAN_SINGLE.get(value),
	set: (value) => Array.isArray(value) ? PARAM_BOOLEAN_REPEATABLE.set(value) : PARAM_BOOLEAN_SINGLE.set(value)
};
// src/experimental/route-resolver/matchers/param-parsers/integers.ts
const PARAM_INTEGER_SINGLE = {
	get: (value) => {
		const num = Number(value);
		if (value && Number.isSafeInteger(num)) return num;
		miss();
	},
	set: (value) => String(value)
};
const PARAM_INTEGER_REPEATABLE = {
	get: (value) => value.filter((v) => v != null).map(PARAM_INTEGER_SINGLE.get),
	set: (value) => value.map(PARAM_INTEGER_SINGLE.set)
};
/**
* Native Param parser for integers.
*
* @internal
*/
const PARAM_PARSER_INT = {
	get: (value) => Array.isArray(value) ? PARAM_INTEGER_REPEATABLE.get(value) : value != null ? PARAM_INTEGER_SINGLE.get(value) : null,
	set: (value) => Array.isArray(value) ? PARAM_INTEGER_REPEATABLE.set(value) : value != null ? PARAM_INTEGER_SINGLE.set(value) : null
};
// src/experimental/route-resolver/matchers/param-parsers/standard-schema.ts
/**
* Normalizes a param parser input, converting a StandardSchema-compliant object
* into a {@link ParamParser} if needed.
*
* @param parser - a param parser or a StandardSchema-compliant validator
*
* @internal
*/
function normalizeParamParser(parser) {
	return "~standard" in parser ? { get(value) {
		const result = parser["~standard"].validate(value);
		if (process.env.NODE_ENV !== "production" && result instanceof Promise) throw new TypeError("async validation is not supported for param parsers");
		if (result.issues) miss(result.issues.map((issue) => issue.message).join(", "));
		return result.value;
	} } : parser;
}
// src/experimental/route-resolver/matchers/matcher-pattern-query.ts
/**
* Matcher for a specific query parameter. It will read and write the parameter
*/
var MatcherPatternQueryParam = class {
	paramName;
	queryKey;
	format;
	parser;
	defaultValue;
	required;
	constructor(paramName, queryKey, format, parser = {}, defaultValue, required) {
		this.paramName = paramName;
		this.queryKey = queryKey;
		this.format = format;
		this.parser = parser;
		this.defaultValue = defaultValue;
		this.required = required;
	}
	match(query) {
		const queryValue = query[this.queryKey];
		let valueBeforeParse = this.format === "value" ? Array.isArray(queryValue) ? queryValue.at(-1) : queryValue : Array.isArray(queryValue) ? queryValue : queryValue == null ? [] : [queryValue];
		let value;
		if (Array.isArray(valueBeforeParse)) {
			if (queryValue === void 0 && this.defaultValue !== void 0) value = toValue(this.defaultValue);
			else try {
				value = (this.parser.get ?? PARAM_PARSER_DEFAULTS.get)(valueBeforeParse);
			} catch (error) {
				if (this.required && this.defaultValue === void 0) throw error;
				value = void 0;
			}
		} else try {
			value = valueBeforeParse === void 0 ? valueBeforeParse : (this.parser.get ?? PARAM_PARSER_DEFAULTS.get)(valueBeforeParse);
		} catch (error) {
			if (this.required && this.defaultValue === void 0) throw error;
		}
		if (value === void 0) {
			if (this.defaultValue !== void 0) value = toValue(this.defaultValue);
			else if (this.required) return null;
		}
		return { [this.paramName]: value };
	}
	build(params) {
		if (!(this.paramName in params)) return {};
		const paramValue = params[this.paramName];
		return { [this.queryKey]: paramValue === void 0 ? void 0 : (this.parser.set ?? PARAM_PARSER_DEFAULTS.set)(paramValue) };
	}
};
// src/experimental/runtime.ts
/**
* Helper to define page properties with file-based routing.
* **Doesn't do anything**, used for types only.
*
* The `FilePath` and `Component` type parameters are injected by the
* `sfc-typed-router` Volar plugin. `FilePath` restricts the `params.path`
* keys to the path params of the file and types the route location of
* `props`. `Component` is the type of the page component and type checks
* `props` against its props. It is only injected when `props` is set and not
* `false`. When omitted, both fall back to loose types.
*
* @param route - route information to be added to this page
*
* @internal
*/
function definePage(route) {
	return route;
}
/**
* Merges route records.
*
* @internal
*
* @param main - main route record
* @param routeRecords - route records to merge
* @returns merged route record
*/
function mergeRouteRecord(main, ...routeRecords) {
	for (const record of routeRecords) {
		const { meta, alias, props } = main;
		assign(main, record);
		main.meta = assign({}, meta, record.meta);
		main.alias = [].concat(alias || [], record.alias || []);
		if (record.props == null) main.props = props;
		else if (typeof record.props == "object") main.props = assign({}, props, record.props);
	}
	return main;
}
/**
* Merges the `definePage()` data of each view into a route record of the
* experimental router. The `meta` of all pages is merged and the `props` of a
* page only apply to its view. Expects `name`, `path`, `alias`, and `params`
* to be removed at build time.
*
* @internal
*
* @param record - route record generated from the file structure, without `props`
* @param pages - `definePage()` data, indexed by view name
* @returns the merged route record
*/
function mergeRouteRecordViews(record, pages) {
	const r = record;
	const meta = assign({}, r.meta);
	const props = {};
	for (const view in pages) {
		const page = pages[view];
		assign(r, page);
		assign(meta, page.meta);
		props[view] = page.props;
	}
	r.meta = meta;
	r.props = props;
	return record;
}
/**
* TODO: native parsers ideas:
* - json -> just JSON.parse(value)
* - boolean -> 'true' | 'false' -> boolean
* - number -> Number(value) -> NaN if not a number
*/
// src/experimental/data-loaders/navigation-guard.ts
/**
* Key to inject the global loading state for loaders used in `useIsDataLoading`.
* @internal
*/
const IS_DATA_LOADING_KEY = Symbol();
/**
* Setups the different Navigation Guards to collect the data loaders from the route records and then to execute them.
* @internal used by the `DataLoaderPlugin`
* @see {@link DataLoaderPlugin}
*/
function setupLoaderGuard(app, { router, isSSR, errors: globalErrors }) {
	if (router[APP_KEY]) {
		if (process.env.NODE_ENV !== "production") diagnostics.VUE_ROUTER_R1007();
		return () => {};
	}
	if (process.env.NODE_ENV === "development" && !isSSR) diagnostics.VUE_ROUTER_R1008();
	router[APP_KEY] = app;
	router[IS_SSR_KEY] = !!isSSR;
	const isDataLoading = shallowRef(false);
	app.provide(IS_DATA_LOADING_KEY, isDataLoading);
	const removeBeforeEach = router.beforeEach((to) => {
		router[PENDING_LOCATION_KEY]?.meta[ABORT_CONTROLLER_KEY]?.abort();
		router[PENDING_LOCATION_KEY] = to;
		to.meta[LOADER_SET_KEY] = /* @__PURE__ */ new Set();
		to.meta[ABORT_CONTROLLER_KEY] = new AbortController();
	});
	const removeBeforeResolve = router.beforeResolve((to, from) => {
		const loaders = to.meta[LOADER_SET_KEY];
		for (const record of to.matched) {
			for (const loader of record.meta.loaders || []) loaders.add(loader);
			for (const name in record.mods) {
				const mod = record.mods[name];
				for (const exportName in mod) if (isDataLoader(mod[exportName])) loaders.add(mod[exportName]);
				for (const loader of (record.components?.[name])?.__loaders || []) if (isDataLoader(loader)) loaders.add(loader);
			}
		}
		const controller = to.meta[ABORT_CONTROLLER_KEY];
		setCurrentContext([]);
		isDataLoading.value = true;
		return Promise.all([...loaders].map((loader) => {
			const { server, lazy, errors } = loader._.options;
			if (isSSR && server === false) return;
			const load = app.runWithContext(() => loader._.load(to, router, from));
			return !isSSR && toLazyValue(lazy, to, from) ? void 0 : load.catch((reason) => {
				const expected = errors === true ? globalErrors : errors;
				if (expected && (Array.isArray(expected) ? expected.some((Err) => reason instanceof Err) : expected(reason))) return;
				throw reason;
			});
		})).then(() => {}, (error) => error instanceof NavigationResult ? (controller.abort(), end(to), error.value) : controller.signal.aborted && error === controller.signal.reason ? false : Promise.reject(error)).finally(() => {
			setCurrentContext([]);
			isDataLoading.value = false;
		});
	});
	function end(to, failed, reason = failed) {
		if (failed) to.meta[ABORT_CONTROLLER_KEY]?.abort(reason);
		if (router[PENDING_LOCATION_KEY] === to) router[PENDING_LOCATION_KEY] = null;
	}
	const removeAfterEach = router.afterEach((to, from, failure) => {
		if (!failure) for (const loader of to.meta[LOADER_SET_KEY]) loader._.getEntry(router)?.commit(to);
		end(to, failure);
	});
	const removeOnError = router.onError((error, to) => end(to, true, error));
	return () => {
		delete router[APP_KEY];
		removeBeforeEach();
		removeBeforeResolve();
		removeAfterEach();
		removeOnError();
	};
}
/**
* Data Loader plugin to add data loading support to Vue Router.
*
* @example
* ```ts
* const router = createRouter({
*   routes,
*   history: createWebHistory(),
* })
*
* const app = createApp({})
* app.use(DataLoaderPlugin, { router })
* app.use(router)
* ```
*/
function DataLoaderPlugin(app, options) {
	app.onUnmount(setupLoaderGuard(app, options));
}
/**
* Return a ref that reflects the global loading state of all loaders within a navigation.
* This state doesn't update if `refresh()` is manually called.
*/
function useIsDataLoading() {
	return inject(IS_DATA_LOADING_KEY);
}
// src/experimental/data-loaders/defineLoader.ts
function defineBasicLoader(nameOrLoader, loaderOrOptions, opts) {
	const loader = typeof nameOrLoader === "function" ? nameOrLoader : loaderOrOptions;
	const options = (typeof loaderOrOptions === "object" ? loaderOrOptions : opts) || {};
	return createDataLoader(options, {
		initial(_entry, _to, router) {
			const initialData = router[INITIAL_DATA_KEY];
			const key = options.key;
			let data;
			if (initialData && key in initialData) {
				data = initialData[key];
				delete initialData[key];
			}
			return data;
		},
		fetch: (_entry, to) => loader(to, { signal: to.meta[ABORT_CONTROLLER_KEY]?.signal })
	});
}
export { DataLoaderPlugin, MatcherPatternHashParam, MatcherPatternPathDynamic, MatcherPatternPathStatic, MatcherPatternQueryParam, PARAM_PARSER_BOOL, PARAM_PARSER_INT, RouterLink, SCROLL_RESTORATION_CAPTURE_DEFAULT, SCROLL_RESTORATION_RESTORE_DEFAULT, SCROLL_RESTORATION_SETUP_LISTENERS_DEFAULT, ScrollRestoration, MatchMiss as _MatchMiss, NavigationResult as _NavigationResult, decode as _decode, encodeHash as _encodeHash, encodeParam as _encodeParam, encodePath as _encodePath, encodeQueryKey as _encodeQueryKey, encodeQueryValue as _encodeQueryValue, mergeRouteRecord as _mergeRouteRecord, mergeRouteRecordViews as _mergeRouteRecordViews, normalizeParamParser as _normalizeParamParser, parseEncodedURL as _parseEncodedURL, experimental_parseURL as _parseURL, experimental_stringifyURL as _stringifyURL, createFixedResolver, defineBasicLoader, defineHashParamParser, definePage, defineParamParser, defineParamParserRaw, experimental_createRouter, getCurrentContext, miss, normalizeRouteRecord, onRouteRendered, reroute, setCurrentContext, toLazyValue, trackRoute, useIsDataLoading, useLink, useScrollRestoration, withLoaderContext };
