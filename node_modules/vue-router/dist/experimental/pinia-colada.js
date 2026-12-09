/*!
* vue-router v5.6.1
* (c) 2026 Eduardo San Martin Morote
* @license MIT
*/
import { a as isSubsetOf, l as ABORT_CONTROLLER_KEY, m as PENDING_LOCATION_KEY, s as trackRoute, t as createDataLoader, u as APP_KEY } from "../createDataLoader-D_cYold0.js";
import { n as useRouter } from "../useApi--qCRhwkd.js";
import { effectScope, getCurrentScope, shallowRef, watch } from "vue";
import { defineQuery, toCacheKey, useQuery, useQueryCache } from "@pinia/colada";
// src/experimental/data-loaders/defineColadaLoader.ts
function defineColadaLoader(nameOrQueryOptions, queryOptionsOrOptions, options = {}) {
	let queryOptions = queryOptionsOrOptions;
	if (typeof nameOrQueryOptions === "function") {
		options = queryOptionsOrOptions || {};
		queryOptions = nameOrQueryOptions;
	}
	const getQueryOptions = (to) => queryOptions(to, { signal: to.meta[ABORT_CONTROLLER_KEY]?.signal });
	const useDefinedQuery = defineQuery(() => {
		const router = useRouter();
		const entry = useDataLoader._.getEntry(router);
		return useQuery(() => {
			const [trackedRoute, params, query, hash] = trackRoute(entry.route.value);
			const resolved = getQueryOptions(trackedRoute);
			return {
				...resolved,
				query: (context) => {
					entry.tracked.set(toCacheKey(resolved.key), {
						params,
						query,
						hash
					});
					return router[APP_KEY].runWithContext(() => resolved.query(context));
				}
			};
		});
	});
	const useDataLoader = createDataLoader(options, {
		initial(entry, to) {
			if (entry.ext) return void 0;
			entry.route = shallowRef(to);
			entry.tracked = /* @__PURE__ */ new Map();
			const scope = effectScope(true);
			const ext = entry.ext = scope.run(useDefinedQuery);
			scope.pause();
			const queryCache = useQueryCache();
			const queryEntry = queryCache.get(getQueryOptions(to).key);
			queryEntry?.deps.forEach((dep) => {
				if ("owner" in dep && dep.owner === scope) queryCache.untrack(queryEntry, dep);
			});
			return ext.data.value;
		},
		fetch(entry, to, _router, reload) {
			const { ext } = entry;
			if (entry.route.value !== to) {
				const tracked = entry.tracked.get(toCacheKey(getQueryOptions(to).key));
				const from = entry.route.value;
				from.meta[ABORT_CONTROLLER_KEY]?.signal.removeEventListener("abort", entry.restore);
				entry.route.value = to;
				to.meta[ABORT_CONTROLLER_KEY]?.signal.addEventListener("abort", entry.restore = () => {
					if (entry.route.value === to) entry.route.value = from;
				});
				reload = !tracked || ext.isLoading.value || !isSubsetOf(tracked.params, to.params) || !isSubsetOf(tracked.query, to.query) || tracked.hash.v != null && tracked.hash.v !== to.hash;
			}
			return ext[reload ? "refetch" : "refresh"]().then(() => {
				if (ext.error.value) throw ext.error.value;
				return ext.data.value;
			});
		},
		extend(entry, router) {
			const { ext } = entry;
			useDefinedQuery();
			if (getCurrentScope()) for (const prop of [
				"data",
				"error",
				"isLoading"
			]) watch(ext[prop], (value) => {
				if (!router[PENDING_LOCATION_KEY]) entry[prop].value = value;
			});
			const load = (to = router.currentRoute.value, reload) => router[APP_KEY].runWithContext(() => useDataLoader._.load(to, router, void 0, void 0, reload)).then(() => ext.state.value);
			return {
				refetch: (to) => load(to, true),
				refresh: (to) => load(to),
				status: ext.status,
				asyncStatus: ext.asyncStatus,
				state: ext.state,
				isPending: ext.isPending
			};
		}
	});
	return useDataLoader;
}
export { defineColadaLoader };
