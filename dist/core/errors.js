/**
 * Tolerating a partially-migrated database.
 *
 * The newsletter schema rolls out table by table, and an admin console that
 * hard-fails on the first missing relation is unusable during that window. The
 * helpers here tell "this table does not exist yet" apart from a real error, so
 * callers can degrade instead of crashing — and only for that specific case.
 */
const getErrorStatus = (error) => {
    if (!error || typeof error !== "object")
        return undefined;
    const status = error.status;
    return typeof status === "number" ? status : undefined;
};
const readString = (error, key) => {
    const value = error[key];
    return typeof value === "string" ? value : "";
};
/** True for "relation/table/function does not exist", false for everything else. */
export function isMissingSupabaseResourceError(error) {
    if (!error || typeof error !== "object")
        return false;
    const status = getErrorStatus(error);
    const code = readString(error, "code");
    const combined = `${readString(error, "message")} ${readString(error, "details")} ${readString(error, "hint")}`.toLowerCase();
    return (status === 404 ||
        // undefined_table
        code === "42P01" ||
        // PostgREST schema cache miss
        code === "PGRST205" ||
        combined.includes("does not exist") ||
        combined.includes("could not find the table") ||
        (combined.includes("relation") && combined.includes("not exist")));
}
/** Turns a missing-table select into an empty result set. */
export function normalizeOptionalSelectResult(result) {
    if (isMissingSupabaseResourceError(result.error)) {
        return { data: [], error: null, unavailable: true };
    }
    return {
        data: (result.data ?? []),
        error: result.error,
        unavailable: false,
    };
}
/**
 * Calls an edge function that may not be deployed yet, remembering the misses
 * so a console that polls does not retry a 404 on every refresh. The cache is
 * per-process; a redeploy clears it.
 */
export function createOptionalFunctionInvoker() {
    const unavailable = new Set();
    return async function invokeOptionalFunction(invoke, name, body) {
        if (unavailable.has(name)) {
            return { data: null, error: null, unavailable: true };
        }
        const { data, error } = await invoke(name, { body });
        if (isMissingSupabaseResourceError(error)) {
            unavailable.add(name);
            return { data: null, error: null, unavailable: true };
        }
        return { data, error, unavailable: false };
    };
}
//# sourceMappingURL=errors.js.map