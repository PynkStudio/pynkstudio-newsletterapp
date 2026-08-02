/**
 * Default entrypoint: the isomorphic core.
 *
 * Server modules are behind `@pynkstudio/newsletterapp/server`, HTTP adapters
 * behind `/http` and `/node`, admin-console helpers behind `/admin`. Keeping
 * the root import browser-safe is what lets a client bundle reuse the merge-tag
 * and preference logic without dragging the dispatcher in.
 */
export * from "./core/index.js";
//# sourceMappingURL=index.d.ts.map