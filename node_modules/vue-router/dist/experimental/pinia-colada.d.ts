/*!
 * vue-router v5.6.1
 * (c) 2026 Eduardo San Martin Morote
 * @license MIT
 */
import { J as _PromiseMerged, K as ErrorDefault, Ot as NavigationResult, c as UseDataLoaderResult, i as DefineDataLoaderOptionsBase_LaxData, li as RouteMap, mi as LocationQuery, n as DataLoaderEntryBase, o as UseDataLoader, r as DefineDataLoaderOptionsBase_DefinedData, t as DataLoaderContextBase, zr as RouteLocationNormalizedLoaded } from "../createDataLoader-BBZTGrIg.js";
import { ShallowRef } from "vue";
import { DefineQueryOptions, UseQueryReturn } from "@pinia/colada";
/**
 * Creates a Pinia Colada data loader with `data` is always defined.
 *
 * @param name - name of the route to have typed routes
 * @param queryOptions - function that returns the query options for a route
 * @param options - options to configure the data loader
 */
export declare function defineColadaLoader<Name extends keyof RouteMap, Data>(name: Name, queryOptions: DefineColadaLoaderQueryOptions<Name, Data>, options?: DefineDataColadaLoaderOptions_DefinedData): UseDataLoaderColada_DefinedData<Data>;
/**
 * Creates a Pinia Colada data loader with `data` is possibly `undefined`.
 *
 * @param name - name of the route to have typed routes
 * @param queryOptions - function that returns the query options for a route
 * @param options - options to configure the data loader
 */
export declare function defineColadaLoader<Name extends keyof RouteMap, Data>(name: Name, queryOptions: DefineColadaLoaderQueryOptions<Name, Data>, options: DefineDataColadaLoaderOptions_LaxData): UseDataLoaderColada_LaxData<Data>;
/**
 * Creates a Pinia Colada data loader with `data` is always defined.
 *
 * @param queryOptions - function that returns the query options for a route
 * @param options - options to configure the data loader
 */
export declare function defineColadaLoader<Data>(queryOptions: DefineColadaLoaderQueryOptions<keyof RouteMap, Data>, options?: DefineDataColadaLoaderOptions_DefinedData): UseDataLoaderColada_DefinedData<Data>;
/**
 * Creates a Pinia Colada data loader with `data` is possibly `undefined`.
 *
 * @param queryOptions - function that returns the query options for a route
 * @param options - options to configure the data loader
 */
export declare function defineColadaLoader<Data>(queryOptions: DefineColadaLoaderQueryOptions<keyof RouteMap, Data>, options: DefineDataColadaLoaderOptions_LaxData): UseDataLoaderColada_LaxData<Data>;
/**
 * Function that returns the query options of a Pinia Colada data loader for a
 * route, e.g. created with `defineQueryOptions()`.
 *
 * @param to - Route to load the data
 * @param context - Context of the navigation
 */
type DefineColadaLoaderQueryOptions<Name extends keyof RouteMap, Data> = (to: RouteLocationNormalizedLoaded<Name>, context: DataColadaLoaderContext) => DefineQueryOptions<Data, ErrorDefault, any>;
/**
 * Options for `defineColadaLoader` when the data is possibly `undefined`.
 */
interface DefineDataColadaLoaderOptions_LaxData extends DefineDataLoaderOptionsBase_LaxData {}
/**
 * Options for `defineColadaLoader` when the data is always defined.
 */
interface DefineDataColadaLoaderOptions_DefinedData extends DefineDataLoaderOptionsBase_DefinedData {}
/**
 * @internal
 */
interface DataColadaLoaderContext extends DataLoaderContextBase {}
interface UseDataLoaderColadaResult<TData, TError = ErrorDefault, TDataInitial extends TData | undefined = TData | undefined> extends UseDataLoaderResult<TData | TDataInitial, ErrorDefault>, Pick<UseQueryReturn<TData, TError, TDataInitial>, 'isPending' | 'status' | 'asyncStatus' | 'state'> {
  /**
   * Equivalent to `useQuery().refetch()`. Refetches the data no matter if its stale or not.
   * @see reload - It also calls `refetch()` but returns an empty promise
   */
  refetch: (to?: RouteLocationNormalizedLoaded) => ReturnType<UseQueryReturn<TData, TError, TDataInitial>['refetch']>;
  /**
   * Equivalent to `useQuery().refresh()`. Refetches the data **only** if it's stale.
   */
  refresh: (to?: RouteLocationNormalizedLoaded) => ReturnType<UseQueryReturn<TData, TError, TDataInitial>['refetch']>;
}
/**
 * Data Loader composable returned by `defineColadaLoader()`.
 */
interface UseDataLoaderColada_LaxData<Data> extends UseDataLoader<Data | undefined, ErrorDefault> {
  /**
   * Data Loader composable returned by `defineColadaLoader()`.
   *
   * @example
   * Returns the Data loader data, isLoading, error etc. Meant to be used in `setup()` or `<script setup>` **without `await`**:
   * ```vue
   * <script setup>
   * const { data, isLoading, error } = useUserData()
   * </script>
   * ```
   *
   * @example
   * It also returns a promise of the data when used in nested loaders. Note this `data` is **not a ref**. This is not meant to be used in `setup()` or `<script setup>`.
   * ```ts
   * export const useUserConnections = defineLoader(async () => {
   *   const user = await useUserData()
   *   return fetchUserConnections(user.id)
   * })
   * ```
   */
  (): _PromiseMerged<Exclude<Data, NavigationResult | undefined>, UseDataLoaderColadaResult<Exclude<Data, NavigationResult> | undefined>>;
}
/**
 * Data Loader composable returned by `defineColadaLoader()`.
 */
interface UseDataLoaderColada_DefinedData<TData> extends UseDataLoader<TData, ErrorDefault> {
  /**
   * Data Loader composable returned by `defineColadaLoader()`.
   *
   * @example
   * Returns the Data loader data, isLoading, error etc. Meant to be used in `setup()` or `<script setup>` **without `await`**:
   * ```vue
   * <script setup>
   * const { data, isLoading, error } = useUserData()
   * </script>
   * ```
   *
   * @example
   * It also returns a promise of the data when used in nested loaders. Note this `data` is **not a ref**. This is not meant to be used in `setup()` or `<script setup>`.
   * ```ts
   * export const useUserConnections = defineLoader(async () => {
   *   const user = await useUserData()
   *   return fetchUserConnections(user.id)
   * })
   * ```
   */
  (): _PromiseMerged<Exclude<TData, NavigationResult | undefined>, UseDataLoaderColadaResult<Exclude<TData, NavigationResult>, ErrorDefault, Exclude<TData, NavigationResult>>>;
}
interface DataLoaderColadaEntry<TData, TError = unknown, TDataInitial extends TData | undefined = TData | undefined> extends DataLoaderEntryBase<TData, TError, TDataInitial> {
  /**
   * Reactive route passed to pinia colada so it automatically refetch
   */
  route: ShallowRef<RouteLocationNormalizedLoaded>;
  /**
   * Tracked routes to know when the data should be refreshed. Key is the key of the query.
   */
  tracked: Map<string, TrackedRoute>;
  /**
   * Extended options for pinia colada
   */
  ext: UseQueryReturn<TData, TError, TDataInitial>;
  /**
   * Binds `ext` back to the previous route when the navigation fails.
   */
  restore?: () => void;
}
interface TrackedRoute {
  params: Partial<LocationQuery>;
  query: Partial<LocationQuery>;
  hash: {
    v: string | null;
  };
}
export type { DataColadaLoaderContext, DataLoaderColadaEntry, DefineColadaLoaderQueryOptions, DefineDataColadaLoaderOptions_DefinedData, DefineDataColadaLoaderOptions_LaxData, UseDataLoaderColadaResult, UseDataLoaderColada_DefinedData, UseDataLoaderColada_LaxData };