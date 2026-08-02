/**
 * Authorization for the operator-facing endpoints (dispatch, digest).
 *
 * Three accepted callers, in order of preference:
 *  1. the scheduler, presenting a dedicated `x-cron-secret`, so the secret the
 *     cron job holds can be rotated without touching the service-role key;
 *  2. an internal service token;
 *  3. a signed-in admin, verified through the host's role RPC.
 */
import { type NewsletterContext } from "./context.js";
export type AuthorizeInput = {
    /** Value of the `x-cron-secret` header, if any. */
    cronSecretHeader?: string | null;
    /** Bearer token from `Authorization`, if any. */
    bearerToken?: string | null;
    /** Role checked against the host's RPC. Default `admin`. */
    requiredRole?: string;
};
export type AuthorizeResult = {
    ok: true;
    via: "cron" | "service" | "admin";
    userId?: string;
} | {
    ok: false;
    status: 401 | 403;
};
export declare function authorizeOperator(context: NewsletterContext, input: AuthorizeInput): Promise<AuthorizeResult>;
//# sourceMappingURL=auth.d.ts.map