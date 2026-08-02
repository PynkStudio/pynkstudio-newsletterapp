/**
 * Tolerating a partially-migrated database.
 *
 * The newsletter schema rolls out table by table, and an admin console that
 * hard-fails on the first missing relation is unusable during that window. The
 * helpers here tell "this table does not exist yet" apart from a real error, so
 * callers can degrade instead of crashing — and only for that specific case.
 */

const getErrorStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
};

const readString = (error: object, key: string): string => {
  const value = (error as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
};

/** True for "relation/table/function does not exist", false for everything else. */
export function isMissingSupabaseResourceError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const status = getErrorStatus(error);
  const code = readString(error, "code");
  const combined =
    `${readString(error, "message")} ${readString(error, "details")} ${readString(error, "hint")}`.toLowerCase();

  return (
    status === 404 ||
    // undefined_table
    code === "42P01" ||
    // PostgREST schema cache miss
    code === "PGRST205" ||
    combined.includes("does not exist") ||
    combined.includes("could not find the table") ||
    (combined.includes("relation") && combined.includes("not exist"))
  );
}

export type OptionalResult<TData> = {
  data: TData;
  error: unknown;
  /** True when the failure was only a missing relation. */
  unavailable: boolean;
};

/** Turns a missing-table select into an empty result set. */
export function normalizeOptionalSelectResult<TRow>(result: {
  data: TRow[] | null;
  error: unknown;
}): OptionalResult<TRow[]> {
  if (isMissingSupabaseResourceError(result.error)) {
    return { data: [], error: null, unavailable: true };
  }

  return {
    data: (result.data ?? []) as TRow[],
    error: result.error,
    unavailable: false,
  };
}

export type OptionalInvoker<TData> = (
  name: string,
  options: { body: Record<string, unknown> },
) => Promise<{ data: TData | null; error: unknown }>;

/**
 * Calls an edge function that may not be deployed yet, remembering the misses
 * so a console that polls does not retry a 404 on every refresh. The cache is
 * per-process; a redeploy clears it.
 */
export function createOptionalFunctionInvoker() {
  const unavailable = new Set<string>();

  return async function invokeOptionalFunction<TData = unknown>(
    invoke: OptionalInvoker<TData>,
    name: string,
    body: Record<string, unknown>,
  ): Promise<OptionalResult<TData | null>> {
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
