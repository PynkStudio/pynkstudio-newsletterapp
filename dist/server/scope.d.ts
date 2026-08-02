/**
 * Tenant scoping — the only place that decides which rows a query may touch.
 *
 * On a multi-tenant host a single forgotten `.eq(tenant_id, …)` sends one
 * tenant's campaign to another tenant's list. That failure is silent, and it is
 * not the kind of thing code review reliably catches across fifty call sites.
 * So the server modules never call `db.from()` directly: they go through the
 * helpers here, which take the *logical* table key and derive both the real
 * table name and the scope from it.
 *
 * Single-tenant hosts leave `tenantId` unset and every helper degrades to a
 * plain query — the filter is added only when there is a tenant to filter by.
 */
import type { NewsletterTableKey } from "../core/config.js";
import type { NewsletterContext } from "./context.js";
export declare function resolveTable(context: NewsletterContext, key: NewsletterTableKey): string;
/** True when this table carries the tenant column *and* a tenant is set. */
export declare function isScoped(context: NewsletterContext, key: NewsletterTableKey): boolean;
/**
 * Adds the tenant column to a row, or to every row of an array.
 *
 * Spread first so an explicit value in `values` wins — a host that already sets
 * the column is not silently overridden.
 */
export declare function withTenant<T extends Record<string, unknown>>(context: NewsletterContext, key: NewsletterTableKey, values: T | T[]): T | T[];
export declare function selectFrom(context: NewsletterContext, key: NewsletterTableKey, columns?: string, options?: {
    count?: "exact" | "planned" | "estimated";
    head?: boolean;
}): any;
export declare function insertInto(context: NewsletterContext, key: NewsletterTableKey, values: Record<string, unknown> | Record<string, unknown>[]): any;
/**
 * Upsert with the conflict target taken from config.
 *
 * The natural key of a scoped table includes the tenant column — `(tenant_id,
 * email)` rather than `(email)` — so the target cannot be hard-coded at the
 * call site without breaking one of the two deployment shapes.
 */
export declare function upsertInto(context: NewsletterContext, key: NewsletterTableKey, values: Record<string, unknown> | Record<string, unknown>[]): any;
export declare function updateIn(context: NewsletterContext, key: NewsletterTableKey, values: Record<string, unknown>): any;
export declare function deleteFrom(context: NewsletterContext, key: NewsletterTableKey): any;
/**
 * Namespaces a rate-limit bucket per tenant.
 *
 * The counter lives outside the tables this module scopes, so it needs its own
 * separation: one shared bucket would let a burst on a busy tenant lock every
 * other tenant's sign-up form.
 */
export declare function scopedBucket(context: NewsletterContext, bucket: string): string;
//# sourceMappingURL=scope.d.ts.map