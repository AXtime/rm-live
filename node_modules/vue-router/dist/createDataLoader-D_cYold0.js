/*!
* vue-router v5.6.1
* (c) 2026 Eduardo San Martin Morote
* @license MIT
*/
import { n as useRouter, t as useRoute } from "./useApi--qCRhwkd.js";
import { f as assign, s as diagnostics } from "./injectionSymbols-B38fr3Ur.js";
import { getCurrentInstance, shallowRef } from "vue";
// src/experimental/data-loaders/navigation-result.ts
/**
* Allows data loaders to change navigation. Called by {@link reroute}.
*
* @internal
*/
var NavigationResult = class {
	value;
	constructor(value) {
		this.value = value;
	}
};
/**
* Changes the navigation from within a data loader. Accepts the same values as a navigation
* guard return: a route location to redirect to, or `false` to cancel the navigation.
*
* @example
* ```ts
* export const useUserData = defineBasicLoader(async (to) => {
*   const user = await fetchUser(to.params.id)
*   if (!user) {
*     reroute('/404')
*   }
*   return user
* })
* ```
*/
function reroute(to) {
	throw new NavigationResult(to);
}
// src/experimental/data-loaders/symbols.ts
/**
* Set of loaders collected for a navigation. Stored on `to.meta`.
* @internal
*/
const LOADER_SET_KEY = Symbol("loaders");
/**
* Added to the composables returned by `defineLoader()` to identify them.
* Allows to extract exported `useData()` from a component.
* @internal
*/
const IS_USE_DATA_LOADER_KEY = Symbol();
/**
* Location of the pending navigation. Stored on the router.
* @internal
*/
const PENDING_LOCATION_KEY = Symbol();
/**
* Marks the absence of a staged value so `commit()` keeps the current data.
* @internal
*/
const STAGED_NO_VALUE = Symbol();
/**
* App that installed the plugin, used for `app.runWithContext()`. Stored on the router.
* @internal
*/
const APP_KEY = Symbol();
/**
* AbortController that aborts when the navigation is canceled. Stored on `to.meta`.
* @internal
*/
const ABORT_CONTROLLER_KEY = Symbol();
/**
* Whether the router runs on the server. Stored on the router.
* @internal
*/
const IS_SSR_KEY = Symbol();
/**
* Initial data generated on the server and consumed on the client by
* `defineBasicLoader()`. Stored on the router.
* @internal
*/
const INITIAL_DATA_KEY = Symbol();
// src/experimental/data-loaders/utils.ts
/**
* Check if a value is a `DataLoader`.
*
* @param loader - the object to check
*/
function isDataLoader(loader) {
	return loader && loader[IS_USE_DATA_LOADER_KEY];
}
/**
* Fallback storage when `AsyncLocalStorage` is missing (browsers). Only one
* router runs there, so a global is safe.
*
* @internal: data loaders authoring only. Use `getCurrentContext` instead.
*/
let currentContext;
const AsyncStorage = globalThis.process?.getBuiltinModule?.("node:async_hooks")?.AsyncLocalStorage;
const asyncStorage = AsyncStorage && new AsyncStorage();
/**
* Get the context of the loader that is currently running. Returns an empty
* array outside of a loader.
*
* @internal: data loaders authoring only.
*/
function getCurrentContext() {
	return (asyncStorage ? asyncStorage.getStore() : currentContext) || [];
}
/**
* Sets the current context for data loaders. This allows for nested loaders to be aware of their parent context.
* INTERNAL ONLY.
*
* @param context - the context to set
* @internal
*/
function setCurrentContext(context) {
	const value = context?.length ? context : null;
	if (asyncStorage) asyncStorage.enterWith(value);
	else currentContext = value;
}
/**
* Restore the current context after a promise is resolved.
* @param promise - promise to wrap
*/
function withLoaderContext(promise) {
	const context = getCurrentContext();
	return promise.finally(() => setCurrentContext(context));
}
/**
* Track the reads of a route and its properties
* @internal
* @param route - route to track
*/
function trackRoute(route) {
	const [params, paramReads] = trackObjectReads(route.params);
	const [query, queryReads] = trackObjectReads(route.query);
	const hash = { v: null };
	return [
		{
			...route,
			get hash() {
				return hash.v = route.hash;
			},
			params,
			query
		},
		paramReads,
		queryReads,
		hash
	];
}
/**
*  Track the reads of an object (that doesn't change) and add the read properties to an object
* @internal
* @param obj - object to track
*/
function trackObjectReads(obj) {
	const reads = {};
	return [new Proxy(obj, { get(target, p, receiver) {
		return reads[p] = Reflect.get(target, p, receiver);
	} }), reads];
}
/**
* Returns `true` if `inner` is a subset of `outer`. Used to check if the
* tracked properties of a route changed.
*
* @internal
* @param inner - the smaller params
* @param outer - the bigger params
*/
function isSubsetOf(inner, outer) {
	for (const key in inner) {
		const innerValue = inner[key];
		const outerValue = outer[key];
		if (Array.isArray(innerValue) && Array.isArray(outerValue) ? innerValue.length !== outerValue.length || innerValue.some((value, i) => value !== outerValue[i]) : innerValue !== outerValue) return false;
	}
	return true;
}
// src/experimental/data-loaders/createDataLoader.ts
/**
* Number of loader functions running synchronously. Outside of them, a
* context is a leftover of a loader awaiting something else.
*/
let running = 0;
/**
* Creates a data loader composable from an implementation. Used by
* `defineBasicLoader()` and `defineColadaLoader()`.
*
* @param options - resolved loader options
* @param impl - implementation hooks
*/
function createDataLoader(options, { initial, fetch, extend }) {
	const entries = /* @__PURE__ */ new WeakMap();
	function load(to, router, from, parent, reload) {
		let entry = entries.get(router);
		if (!entry) entries.set(router, entry = {
			data: shallowRef(),
			error: shallowRef(null),
			isLoading: shallowRef(false),
			children: /* @__PURE__ */ new Set(),
			staged: STAGED_NO_VALUE,
			stagedError: null,
			commit
		});
		if (entry.pendingTo && (entry.pendingTo === to || entry.pendingTo === router[PENDING_LOCATION_KEY])) return entry.pendingLoad;
		const context = getCurrentContext();
		if (process.env.NODE_ENV !== "production" && parent && parent !== context[0]) diagnostics.VUE_ROUTER_R1001({ key: String(options.key) });
		setCurrentContext([
			entry,
			router,
			to
		]);
		entry.pendingTo = to;
		const initialData = initial(entry, to, router);
		if (initialData !== void 0) {
			entry.data.value = initialData;
			setCurrentContext(context);
			return entry.pendingLoad = Promise.resolve();
		}
		entry.isLoading.value = true;
		entry.staged = STAGED_NO_VALUE;
		entry.stagedError = entry.error.value;
		const settle = (fn) => {
			setCurrentContext(context);
			if (entry.pendingLoad === pendingLoad) try {
				fn();
			} finally {
				entry.isLoading.value = false;
				if (!to.meta[ABORT_CONTROLLER_KEY]?.signal.aborted && to !== router[PENDING_LOCATION_KEY]) entry.commit(to);
			}
		};
		running++;
		const result = fetch(entry, to, router, reload);
		running--;
		const pendingLoad = Promise.resolve(result).then((data) => settle(() => {
			if (data instanceof NavigationResult) {
				if (process.env.NODE_ENV !== "production") {
					diagnostics.VUE_ROUTER_R1002();
					warnNonExposedLoader(to);
				}
				throw data;
			}
			entry.staged = data;
			entry.stagedError = null;
		}), (error) => settle(() => {
			if (error instanceof NavigationResult) {
				if (process.env.NODE_ENV !== "production") warnNonExposedLoader(to);
				throw error;
			}
			entry.stagedError = error;
			if (!toLazyValue(options.lazy, to, from) || router[IS_SSR_KEY]) throw error;
		}));
		setCurrentContext(context);
		return entry.pendingLoad = pendingLoad;
	}
	function commit(to) {
		if (this.pendingTo === to && !this.isLoading.value) {
			if (this.staged !== STAGED_NO_VALUE) {
				this.data.value = this.staged;
				this.staged = STAGED_NO_VALUE;
			}
			this.error.value = this.stagedError;
			this.pendingTo = null;
			for (const child of this.children) child.commit(to);
		}
	}
	function warnNonExposedLoader(to) {
		const loaders = to.meta[LOADER_SET_KEY];
		if (loaders && !loaders.has(useDataLoader)) diagnostics.VUE_ROUTER_R1004({ key: options.key ? ` (loader key: "${String(options.key)}")` : "" });
	}
	const useDataLoader = (() => {
		const context = getCurrentInstance() && !running ? [] : getCurrentContext();
		const [parentEntry, _router, _route] = context;
		const router = _router || useRouter();
		const route = _route || useRoute();
		let entry = entries.get(router);
		if (!entry || parentEntry && entry.pendingTo !== route) {
			router[APP_KEY].runWithContext(() => load(route, router, void 0, parentEntry, !!entry));
			entry = entries.get(router);
		}
		if (parentEntry) {
			if (process.env.NODE_ENV !== "production" && parentEntry === entry) diagnostics.VUE_ROUTER_R1005({ key: String(options.key) });
			parentEntry.children.add(entry);
		}
		const { data, error, isLoading } = entry;
		const promise = entry.pendingLoad.then(() => entry.staged === STAGED_NO_VALUE ? data.value : entry.staged, (e) => parentEntry ? Promise.reject(e) : null).finally(() => setCurrentContext(context));
		setCurrentContext(context);
		return assign(promise, {
			data,
			error,
			isLoading,
			reload: (to = router.currentRoute.value) => router[APP_KEY].runWithContext(() => load(to, router, void 0, void 0, true))
		}, extend && extend(entry, router));
	});
	useDataLoader[IS_USE_DATA_LOADER_KEY] = true;
	useDataLoader._ = {
		load,
		options,
		getEntry: (router) => entries.get(router)
	};
	return useDataLoader;
}
const toLazyValue = (lazy, to, from) => typeof lazy === "function" ? lazy(to, from) : lazy;
export { isSubsetOf as a, withLoaderContext as c, INITIAL_DATA_KEY as d, IS_SSR_KEY as f, reroute as g, NavigationResult as h, isDataLoader as i, ABORT_CONTROLLER_KEY as l, PENDING_LOCATION_KEY as m, toLazyValue as n, setCurrentContext as o, LOADER_SET_KEY as p, getCurrentContext as r, trackRoute as s, createDataLoader as t, APP_KEY as u };
