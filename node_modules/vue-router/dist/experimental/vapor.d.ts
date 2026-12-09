/*!
 * vue-router v5.6.1
 * (c) 2026 Eduardo San Martin Morote
 * @license MIT
 */
import { an as RouterLinkSlotScope, ct as RouterViewProps, en as UseLinkOptions, in as RouterLinkPropsTyped, rn as RouterLinkProps, sn as UseLinkReturn, tn as useLink, zr as RouteLocationNormalizedLoaded } from "../createDataLoader-BBZTGrIg.js";
import { Block } from "vue";
/**
 * Vapor version of the experimental `RouterLink`. Renders a link that
 * triggers a navigation on click.
 */
export declare const RouterLink: RouterLinkI;
/**
 * Typed version of the Vapor `RouterLink` component.
 *
 * @internal
 */
interface RouterLinkI {
  new (): {
    $props: Omit<RouterLinkPropsTyped<false>, 'custom'>;
    $slots: {
      default?: (scope: RouterLinkSlotScope) => Block;
    };
  };
  /**
   * Access to `useLink()` without depending on using vue-router
   *
   * @internal
   */
  useLink: typeof useLink;
}
/**
 * Vapor version of `RouterView`. Displays the component of the current route.
 */
export declare const RouterView: {
  new (): {
    $props: RouterViewProps;
    $slots: {
      default?: (scope: {
        /**
         * Route component, rendered with `<component :is="Component" />`.
         * `undefined` if no component matches.
         */
        Component: Block | undefined;
        route: RouteLocationNormalizedLoaded;
      }) => Block;
    };
  };
};
export type { RouterLinkProps, RouterLinkSlotScope, RouterViewProps, UseLinkOptions, UseLinkReturn };