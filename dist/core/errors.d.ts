/**
 * Tolerating a partially-migrated database.
 *
 * The newsletter schema rolls out table by table, and an admin console that
 * hard-fails on the first missing relation is unusable during that window. The
 * helpers here tell "this table does not exist yet" apart from a real error, so
 * callers can degrade instead of crashing — and only for that specific case.
 */
/** True for "relation/table/function does not exist", false for everything else. */
export declare function isMissingSupabaseResourceError(error: unknown): boolean;
export type OptionalResult<TData> = {
    data: TData;
    error: unknown;
    /** True when the failure was only a missing relation. */
    unavailable: boolean;
};
/** Turns a missing-table select into an empty result set. */
export declare function normalizeOptionalSelectResult<TRow>(result: {
    data: TRow[] | null;
    error: unknown;
}): OptionalResult<TRow[]>;
export type OptionalInvoker<TData> = (name: string, options: {
    body: Record<string, unknown>;
}) => Promise<{
    data: TData | null;
    error: unknown;
}>;
/**
 * Calls an edge function that may not be deployed yet, remembering the misses
 * so a console that polls does not retry a 404 on every refresh. The cache is
 * per-process; a redeploy clears it.
 */
export declare function createOptionalFunctionInvoker(): <TData = unknown>(invoke: OptionalInvoker<TData>, name: string, body: Record<string, unknown>) => Promise<OptionalResult<TData | null>>;
//# sourceMappingURL=errors.d.ts.map