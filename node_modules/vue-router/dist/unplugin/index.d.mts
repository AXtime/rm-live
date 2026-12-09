/*!
 * vue-router v5.6.1
 * (c) 2026 Eduardo San Martin Morote
 * @license MIT
 */
import { C as createTreeNodeValue, S as TreeNodeValueStatic, _ as getPascalCaseRouteName, a as ResolvedOptions, b as TreeNodeValueGroup, c as RoutesFolderOptionResolved, g as getFileBasedRouteName, h as EditableTreeNode, i as ParamParsersOptions, l as ServerContext, o as RoutesFolder, p as resolveOptions, r as Options, s as RoutesFolderOption, t as DEFAULT_OPTIONS, v as TreeNode, x as TreeNodeValueParam, y as TreeNodeValue } from "../options-YtxG0reO.mjs";
import { StringFilter } from "unplugin";
import { Plugin } from "vite";
export declare function createRoutesContext(options: ResolvedOptions): {
  scanPages: (startWatchers?: boolean) => Promise<void>;
  writeConfigFiles: () => void;
  setServerContext: (_server: ServerContext) => void;
  stopWatcher: () => void;
  generateRoutes: () => string;
  generateResolver: () => string;
  definePageTransform(code: string, id: string): import("unplugin").Thenable<import("unplugin").TransformResult>;
};
/**
 * Options of {@link compileStringPathMatcher}.
 */
interface CompileStringPathMatcherOptions extends Pick<Options, 'caseSensitive' | 'trailingSlash'> {}
/**
 * Options of {@link compileFilePathMatcher}.
 */
interface CompileFilePathMatcherOptions extends CompileStringPathMatcherOptions, Pick<Options, 'pathParser'> {}
/**
 * Path matcher compiled by {@link compileFilePathMatcher} or
 * {@link compileStringPathMatcher}.
 */
interface CompiledPathMatcher {
  /**
   * Expression that creates the path matcher, e.g.
   * `new MatcherPatternPathStatic('/about', true)`.
   */
  code: string;
  /**
   * Names used in {@link code}. Import them from `vue-router/experimental`.
   */
  imports: string[];
  /**
   * Params of the path, in order.
   */
  params: Array<{
    name: string;
    optional: boolean;
    repeatable: boolean;
  }>;
  /**
   * Score of the path. Sort paths with {@link comparePathScore}.
   */
  score: number[][];
}
/**
 * Compiles a path in the file syntax (e.g. `users/[id=int]/[[tab]]`) into the
 * code of a path matcher for `createFixedResolver()`. This is the syntax of
 * the files in the pages folder, without the extension. Prefer it to
 * {@link compileStringPathMatcher}: it supports param parsers. Use it to
 * generate a resolver from routes that do not come from files.
 *
 * @param path - path of the route, relative to the pages folder
 * @param options - same as the options of the plugin
 */
export declare function compileFilePathMatcher(path: string, options?: CompileFilePathMatcherOptions): CompiledPathMatcher;
/**
 * Compiles a path in the string syntax of `createRouter()` (e.g.
 * `/users/:id(\\d+)?`) into the code of a path matcher for
 * `createFixedResolver()`. Prefer {@link compileFilePathMatcher}.
 *
 * @param path - full path of the route, starting with `/`
 * @param options - same as the options of the plugin
 */
export declare function compileStringPathMatcher(path: string, options?: CompileStringPathMatcherOptions): CompiledPathMatcher;
/**
 * Compares two path scores, e.g. the `score` returned by
 * {@link compileFilePathMatcher}. Use it with `Array.prototype.sort()` to order
 * the records given to `createFixedResolver()`.
 *
 * @param a - score of the first path
 * @param b - score of the second path
 * @returns `< 0` if `a` must be matched first, `> 0` if `b` must be matched
 * first, `0` if they have the same priority
 */
export declare function comparePathScore(a: number[][], b: number[][]): number;
/**
 * {@link AutoExportLoaders} options.
 */
interface AutoExportLoadersOptions {
  /**
   * Filter page components to apply the auto-export. Passed to `transform.filter.id`.
   */
  transformFilter: StringFilter;
  /**
   * Globs to match the paths of the loaders.
   */
  loadersPathsGlobs: string | string[];
  /**
   * Root of the project. All paths are resolved relatively to this one.
   * @default `process.cwd()`
   */
  root?: string;
}
/**
 * Vite Plugin to automatically export loaders from page components.
 *
 * @param options Options
 * @experimental - This API is experimental and can be changed in the future. It's used internally by `experimental.autoExportsDataLoaders`

 */
export declare function AutoExportLoaders({ transformFilter, loadersPathsGlobs, root }: AutoExportLoadersOptions): Plugin;
declare const _default: import("unplugin").UnpluginInstance<Options | undefined, boolean>;
/**
 * Adds useful auto imports to the AutoImport config:
 * @example
 * ```js
 * import { VueRouterAutoImports } from 'vue-router/unplugin'
 *
 * AutoImport({
 *   imports: [VueRouterAutoImports],
 * }),
 * ```
 */
export declare const VueRouterAutoImports: Record<string, Array<string | [importName: string, alias: string]>>;
export { type AutoExportLoadersOptions, type CompileFilePathMatcherOptions, type CompileStringPathMatcherOptions, type CompiledPathMatcher, DEFAULT_OPTIONS, EditableTreeNode, type Options, type ParamParsersOptions, type ResolvedOptions, type RoutesFolder, type RoutesFolderOption, type RoutesFolderOptionResolved, type TreeNode, type TreeNodeValue, type TreeNodeValueGroup, type TreeNodeValueParam, type TreeNodeValueStatic, createTreeNodeValue, _default as default, getFileBasedRouteName, getPascalCaseRouteName, resolveOptions };