/**
 * Authorization for the operator-facing endpoints (dispatch, digest).
 *
 * Three accepted callers, in order of preference:
 *  1. the scheduler, presenting a dedicated `x-cron-secret`, so the secret the
 *     cron job holds can be rotated without touching the service-role key;
 *  2. an internal service token;
 *  3. a signed-in admin, verified through the host's role RPC.
 */
import { contextLogger, timingSafeEqual, type NewsletterContext } from "./context.ts";

export type AuthorizeInput = {
  /** Value of the `x-cron-secret` header, if any. */
  cronSecretHeader?: string | null;
  /** Bearer token from `Authorization`, if any. */
  bearerToken?: string | null;
  /** Role checked against the host's RPC. Default `admin`. */
  requiredRole?: string;
};

export type AuthorizeResult =
  | { ok: true; via: "cron" | "service" | "admin"; userId?: string }
  | { ok: false; status: 401 | 403 };

export async function authorizeOperator(
  context: NewsletterContext,
  input: AuthorizeInput,
): Promise<AuthorizeResult> {
  const configuredSecret = context.cronSecret?.();
  if (configuredSecret && input.cronSecretHeader) {
    if (timingSafeEqual(input.cronSecretHeader, configuredSecret)) {
      return { ok: true, via: "cron" };
    }
  }

  const token = input.bearerToken?.trim();
  if (!token) {
    return { ok: false, status: 401 };
  }

  if (context.isServiceToken?.(token)) {
    return { ok: true, via: "service" };
  }

  if (!context.getUserFromToken) {
    return { ok: false, status: 401 };
  }

  const user = await context.getUserFromToken(token);
  if (!user?.id) {
    return { ok: false, status: 401 };
  }

  const { data: hasRole, error } = await context.db.rpc(context.config.rpc.hasRole, {
    _user_id: user.id,
    _role: input.requiredRole ?? "admin",
  });

  if (error) {
    contextLogger(context).error("Role check failed", error);
    return { ok: false, status: 403 };
  }

  if (!hasRole) {
    return { ok: false, status: 403 };
  }

  return { ok: true, via: "admin", userId: user.id };
}
