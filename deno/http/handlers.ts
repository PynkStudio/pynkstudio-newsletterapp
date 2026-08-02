/**
 * Fetch-API handler factories: `(Request) => Promise<Response>`.
 *
 * These are what a Supabase Edge Function mounts (`Deno.serve(createSubscribeHandler(ctx))`),
 * and they work unchanged in any Fetch-based host. Node/Vercel `(req, res)`
 * routes are in `@pynkstudio/newsletterapp/node`.
 *
 * Every handler is a thin mapping from HTTP to a server function and back:
 * decisions belong in `../server`, not here.
 */
import {
  TRACKING_PIXEL_GIF,
  TRACKING_PIXEL_HEADERS,
  TRACKING_REDIRECT_HEADERS,
} from "../core/tracking.ts";
import { authorizeOperator } from "../server/auth.ts";
import { confirmNewsletterSubscription, inspectConfirmationToken } from "../server/confirm.ts";
import { dispatchNewsletters, type DispatchOptions } from "../server/dispatch.ts";
import { runNewsletterDigest, type RunDigestOptions } from "../server/digest.ts";
import { updateMyNewsletterSubscription } from "../server/my-subscription.ts";
import { subscribeToNewsletter } from "../server/subscribe.ts";
import { applySuppressionEvent, parseSuppressionEvent } from "../server/suppression.ts";
import { registerNewsletterOpen, resolveNewsletterClick } from "../server/tracking.ts";
import { applyUnsubscribe, inspectUnsubscribeToken } from "../server/unsubscribe.ts";
import {
  resolveContext,
  type NewsletterContextSource,
} from "../server/context.ts";
import {
  bearerToken,
  clientIp,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from "./responses.ts";

export type FetchHandler = (request: Request) => Promise<Response>;

/* -------------------------------------------------------------------------- */
/* Subscribe                                                                   */
/* -------------------------------------------------------------------------- */

export function createSubscribeHandler(source: NewsletterContextSource): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method === "OPTIONS") return preflightResponse();
    if (request.method !== "POST") return methodNotAllowed("POST");

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    const result = await subscribeToNewsletter(context, {
      email: body.email,
      consent: body.consent,
      honeypot: body.website ?? body.company,
      preferredLanguage: body.preferredLanguage ?? body.preferred_language,
      source: body.source,
      clientIp: clientIp(request),
      accessToken: bearerToken(request),
    });

    if (result.ok) {
      // The outcome is never disclosed: "we sent a confirmation" and "this
      // address is already subscribed" must be indistinguishable from outside.
      return jsonResponse({ success: true });
    }

    switch (result.error) {
      case "invalid_email":
        return jsonResponse({ error: "Valid email is required" }, 400);
      case "consent_required":
        return jsonResponse({ error: "Consent is required" }, 400);
      case "rate_limited":
        return jsonResponse({ error: "Too many requests" }, 429);
      default:
        return jsonResponse({ error: "Failed to subscribe" }, 500);
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Confirm                                                                     */
/* -------------------------------------------------------------------------- */

export function createConfirmHandler(source: NewsletterContextSource): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method === "OPTIONS") return preflightResponse();
    if (request.method !== "GET" && request.method !== "POST") {
      return methodNotAllowed("GET, POST");
    }

    const url = new URL(request.url);
    let token = url.searchParams.get("token");

    if (request.method === "POST") {
      const body = await readJsonBody(request);
      if (typeof body.token === "string") token = body.token;
    }

    if (!token) return jsonResponse({ error: "Token is required" }, 400);

    if (request.method === "GET") {
      const state = await inspectConfirmationToken(context, token);
      if (!state) return jsonResponse({ error: "Invalid or expired token" }, 404);
      return jsonResponse({ ...state });
    }

    const result = await confirmNewsletterSubscription(context, token);

    if (result.ok) {
      return jsonResponse({
        success: true,
        alreadyConfirmed: result.alreadyConfirmed,
        email: result.email,
        language: result.language,
      });
    }

    switch (result.error) {
      case "not_found":
        return jsonResponse({ error: "Invalid or expired token" }, 404);
      case "expired":
        return jsonResponse({ error: "Invalid or expired token", expired: true }, 410);
      default:
        return jsonResponse({ error: "Failed to confirm subscription" }, 500);
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Signed-in self-service                                                      */
/* -------------------------------------------------------------------------- */

export function createMySubscriptionHandler(source: NewsletterContextSource): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method === "OPTIONS") return preflightResponse();
    if (request.method !== "POST") return methodNotAllowed("POST");

    const token = bearerToken(request);
    if (!token || !context.getUserFromToken) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const user = await context.getUserFromToken(token);
    if (!user?.id || !user.email) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const body = await readJsonBody(request);
    const result = await updateMyNewsletterSubscription(context, {
      userId: user.id,
      userEmail: user.email,
      subscribed: typeof body.subscribed === "boolean" ? body.subscribed : undefined,
      source: body.source,
    });

    if (!result.ok) {
      return jsonResponse({ error: "Failed to update newsletter subscription" }, 500);
    }

    return jsonResponse({
      success: true,
      email: result.email,
      subscribed: result.subscribed,
      preferences: result.preferences,
      globallySuppressed: result.globallySuppressed,
    });
  };
}

/* -------------------------------------------------------------------------- */
/* Unsubscribe                                                                 */
/* -------------------------------------------------------------------------- */

export function createUnsubscribeHandler(source: NewsletterContextSource): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method === "OPTIONS") return preflightResponse();
    if (request.method !== "GET" && request.method !== "POST") {
      return methodNotAllowed("GET, POST");
    }

    const url = new URL(request.url);
    let token = url.searchParams.get("token");
    let messageContext = url.searchParams.get("context");
    let oneClick = false;
    let body: Record<string, unknown> = {};

    if (request.method === "POST") {
      const contentType = request.headers.get("content-type") ?? "";

      if (contentType.includes("application/x-www-form-urlencoded")) {
        // RFC 8058: the provider POSTs exactly this body, with no token in it.
        const params = new URLSearchParams(await request.text());
        oneClick = params.get("List-Unsubscribe") === "One-Click";
        if (!oneClick) {
          token = params.get("token") ?? token;
        }
      } else {
        body = await readJsonBody(request);
        if (typeof body.token === "string") token = body.token;
        if (typeof body.context === "string" && body.context.trim()) {
          messageContext = body.context.trim().slice(0, 128);
        }
      }
    }

    if (!token) return jsonResponse({ error: "Token is required" }, 400);

    if (request.method === "GET") {
      const state = await inspectUnsubscribeToken(context, token, messageContext);
      if (!state) return jsonResponse({ error: "Invalid or expired token" }, 404);
      return jsonResponse({ ...state });
    }

    const result = await applyUnsubscribe(context, {
      token,
      oneClick,
      preferences: (body.preferences ?? null) as Record<string, unknown> | null,
      reasonCode: body.reasonCode ?? body.reason_code,
      reasonText: body.reasonText ?? body.reason_text,
      source: body.source,
      messageContext,
    });

    if (!result.ok) {
      return result.error === "not_found"
        ? jsonResponse({ error: "Invalid or expired token" }, 404)
        : jsonResponse({ error: "Failed to process unsubscribe" }, 500);
    }

    return jsonResponse({
      success: true,
      email: result.email,
      preferences: result.preferences,
      globallySuppressed: result.globallySuppressed,
    });
  };
}

/* -------------------------------------------------------------------------- */
/* Suppression webhook                                                         */
/* -------------------------------------------------------------------------- */

export type SuppressionHandlerOptions = {
  /**
   * Authorizes the webhook caller. Required — an unauthenticated caller could
   * suppress arbitrary addresses.
   */
  authorize: (request: Request) => Promise<boolean> | boolean;
};

export function createSuppressionHandler(
  source: NewsletterContextSource,
  options: SuppressionHandlerOptions,
): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method !== "POST") return methodNotAllowed("POST");

    if (!(await options.authorize(request))) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const event = parseSuppressionEvent(await request.text());
    if (!event) return jsonResponse({ error: "Invalid payload" }, 400);

    const result = await applySuppressionEvent(context, event);
    return result.ok
      ? jsonResponse({ success: true })
      : jsonResponse({ error: "Failed to write suppression" }, 500);
  };
}

/* -------------------------------------------------------------------------- */
/* Dispatch and digest                                                         */
/* -------------------------------------------------------------------------- */

export type DispatchHandlerOptions = Omit<DispatchOptions, "messageId" | "processEvents">;

export function createDispatchHandler(
  source: NewsletterContextSource,
  options: DispatchHandlerOptions = {},
): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method === "OPTIONS") return preflightResponse();
    if (request.method !== "POST") return methodNotAllowed("POST");

    const auth = await authorizeOperator(context, {
      cronSecretHeader: request.headers.get("x-cron-secret"),
      bearerToken: bearerToken(request),
    });

    if (!auth.ok) {
      return jsonResponse({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, auth.status);
    }

    const body = await readJsonBody(request);

    try {
      const summary = await dispatchNewsletters(context, {
        ...options,
        messageId: typeof body.messageId === "string" ? body.messageId : null,
        processEvents: typeof body.processEvents === "boolean" ? body.processEvents : undefined,
      });

      return jsonResponse({ success: true, ...summary });
    } catch (error) {
      context.logger?.error("Newsletter dispatch failed", error);
      return jsonResponse({ error: "Dispatch failed" }, 500);
    }
  };
}

export type DigestHandlerOptions<TItem> = Omit<
  RunDigestOptions<TItem>,
  "startDate" | "endDate" | "days" | "recipientEmail" | "issueLabel"
>;

export function createDigestHandler<TItem>(
  source: NewsletterContextSource,
  options: DigestHandlerOptions<TItem>,
): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method === "OPTIONS") return preflightResponse();
    if (request.method !== "POST") return methodNotAllowed("POST");

    const auth = await authorizeOperator(context, {
      cronSecretHeader: request.headers.get("x-cron-secret"),
      bearerToken: bearerToken(request),
    });

    if (!auth.ok) {
      return jsonResponse({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, auth.status);
    }

    const body = await readJsonBody(request);

    try {
      const result = await runNewsletterDigest(context, {
        ...options,
        startDate: typeof body.startDate === "string" ? body.startDate : null,
        endDate: typeof body.endDate === "string" ? body.endDate : null,
        days: typeof body.days === "number" ? body.days : null,
        recipientEmail: typeof body.recipientEmail === "string" ? body.recipientEmail : null,
        issueLabel: typeof body.issueLabel === "string" ? body.issueLabel : null,
      });

      return jsonResponse({ success: true, ...result });
    } catch (error) {
      context.logger?.error("Newsletter digest failed", error);
      return jsonResponse({ error: "Digest failed" }, 500);
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Tracking                                                                    */
/* -------------------------------------------------------------------------- */

/** Always answers with the pixel: a tracking error must not break the image. */
export function createOpenTrackingHandler(source: NewsletterContextSource): FetchHandler {
  const pixel = () =>
    new Response(TRACKING_PIXEL_GIF, { status: 200, headers: TRACKING_PIXEL_HEADERS });

  return async (request) => {
    const context = resolveContext(source);
    if (request.method !== "GET" && request.method !== "HEAD") return pixel();

    const url = new URL(request.url);
    await registerNewsletterOpen(context, {
      deliveryId: url.searchParams.get("delivery"),
      token: url.searchParams.get("token"),
    });

    return pixel();
  };
}

export function createClickTrackingHandler(source: NewsletterContextSource): FetchHandler {
  return async (request) => {
    const context = resolveContext(source);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return methodNotAllowed("GET, HEAD");
    }

    const url = new URL(request.url);
    const { location } = await resolveNewsletterClick(context, {
      deliveryId: url.searchParams.get("delivery"),
      token: url.searchParams.get("token"),
      url: url.searchParams.get("url"),
    });

    return new Response(null, {
      status: 302,
      headers: { ...TRACKING_REDIRECT_HEADERS, Location: location },
    });
  };
}
