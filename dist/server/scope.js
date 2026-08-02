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
export function resolveTable(context, key) {
    return context.config.tables[key];
}
/** True when this table carries the tenant column *and* a tenant is set. */
export function isScoped(context, key) {
    return context.tenantId != null && context.config.tenantScopedTables.includes(key);
}
function applyScope(context, key, builder) {
    if (!isScoped(context, key))
        return builder;
    return builder.eq(context.config.tenantColumn, context.tenantId);
}
/**
 * Adds the tenant column to a row, or to every row of an array.
 *
 * Spread first so an explicit value in `values` wins — a host that already sets
 * the column is not silently overridden.
 */
export function withTenant(context, key, values) {
    if (!isScoped(context, key))
        return values;
    const column = context.config.tenantColumn;
    const stamp = (row) => ({ [column]: context.tenantId, ...row });
    return Array.isArray(values) ? values.map(stamp) : stamp(values);
}
export function selectFrom(context, key, columns = "*", options) {
    const query = context.db.from(resolveTable(context, key));
    return applyScope(context, key, options ? query.select(columns, options) : query.select(columns));
}
export function insertInto(context, key, values) {
    return context.db.from(resolveTable(context, key)).insert(withTenant(context, key, values));
}
/**
 * Upsert with the conflict target taken from config.
 *
 * The natural key of a scoped table includes the tenant column — `(tenant_id,
 * email)` rather than `(email)` — so the target cannot be hard-coded at the
 * call site without breaking one of the two deployment shapes.
 */
export function upsertInto(context, key, values) {
    const conflictTarget = context.config.conflictTargets[key];
    const payload = withTenant(context, key, values);
    return conflictTarget
        ? context.db.from(resolveTable(context, key)).upsert(payload, { onConflict: conflictTarget })
        : context.db.from(resolveTable(context, key)).upsert(payload);
}
export function updateIn(context, key, values) {
    return applyScope(context, key, context.db.from(resolveTable(context, key)).update(values));
}
export function deleteFrom(context, key) {
    return applyScope(context, key, context.db.from(resolveTable(context, key)).delete());
}
/**
 * Namespaces a rate-limit bucket per tenant.
 *
 * The counter lives outside the tables this module scopes, so it needs its own
 * separation: one shared bucket would let a burst on a busy tenant lock every
 * other tenant's sign-up form.
 */
export function scopedBucket(context, bucket) {
    return context.tenantId ? `${bucket}:${context.tenantId}` : bucket;
}
//# sourceMappingURL=scope.js.map