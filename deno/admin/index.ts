/**
 * Admin-console logic, isomorphic and copy-free.
 *
 * Deliberately excludes markup, styling and user-facing strings: the console
 * owns those. What lives here is what must not drift from the dispatcher —
 * translation handling, readiness rules, the saved payload, delivery metrics.
 */
export * from "./composer.ts";
export * from "./metrics.ts";
