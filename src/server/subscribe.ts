/**
 * Public subscribe endpoint logic — the only newsletter surface an anonymous
 * visitor can reach, and therefore the one that has to assume abuse.
 *
 * Defences, in order: honeypot, explicit consent, per-IP rate limit, per-address
 * cooldown. The per-address cooldown alone is not enough — without an IP limit
 * an attacker iterates over addresses and uses the brand's domain to deliver
 * unsolicited confirmation mail.
 *
 * Every outcome that involves a real address is reported as plain success, so
 * the endpoint cannot be used to probe who is already subscribed.
 */
import {
  AUTOMATION_CONFIRMATION,
  automationNumber,
  normalizeSystemAutomation,
} from "../core/automations.js";
import { isMissingSupabaseResourceError } from "../core/errors.js";
import { isValidEmail, normalizeEmail } from "../core/email-address.js";
import { normalizeLanguage } from "../core/language.js";
import { activateNewsletterSubscription } from "./activation.js";
import {
  insertInto,
  scopedBucket,
  selectFrom,
  updateIn,
  upsertInto,
} from "./scope.js";

import {
  contextLogger,
  contextNow,
  contextToken,
  contextUUID,
  requireTemplateSender,
  type NewsletterContext,
} from "./context.js";

export type SubscribeInput = {
  email: unknown;
  /** Must be exactly `true`. Consent is never inferred. */
  consent: unknown;
  /** Hidden field(s); any value at all means a bot filled the form. */
  honeypot?: unknown;
  preferredLanguage?: unknown;
  source?: unknown;
  /** Caller-resolved client IP, used for the rate-limit bucket. */
  clientIp?: string | null;
  /** Bearer token of the visitor, when the form was submitted while signed in. */
  accessToken?: string | null;
};

export type SubscribeOutcome =
  /** Address was verified (signed-in owner, or confirmation disabled): live now. */
  | "activated"
  /** Double opt-in email queued. */
  | "confirmation_sent"
  /** Within the resend cooldown — token refreshed, no second email. */
  | "confirmation_throttled"
  /** Honeypot tripped, or already subscribed. Reported as success on purpose. */
  | "ignored";

export type SubscribeResult =
  | { ok: true; outcome: SubscribeOutcome }
  | { ok: false; error: "invalid_email" | "consent_required" | "rate_limited" | "failed" };

export async function subscribeToNewsletter(
  context: NewsletterContext,
  input: SubscribeInput,
): Promise<SubscribeResult> {
  const { config } = context;
  const log = contextLogger(context);

  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) {
    return { ok: false, error: "invalid_email" };
  }

  if (input.consent !== true) {
    return { ok: false, error: "consent_required" };
  }

  if (typeof input.honeypot === "string" && input.honeypot.trim()) {
    return { ok: true, outcome: "ignored" };
  }

  const preferredLanguage = normalizeLanguage(
    config,
    typeof input.preferredLanguage === "string" ? input.preferredLanguage : null,
  );
  const source =
    typeof input.source === "string" && input.source.trim()
      ? input.source.trim().slice(0, 64)
      : "homepage";

  if (input.clientIp) {
    const limit = config.subscribeRateLimit;
    const { data: allowed, error: rateLimitError } = await context.db.rpc(
      config.rpc.consumeRateLimit,
      {
        // Per-tenant bucket: sharing one counter across tenants would let a
        // burst on a busy tenant lock everybody else's sign-up form.
        p_bucket: scopedBucket(context, limit.bucket),
        p_identifier: input.clientIp,
        p_max_requests: limit.maxRequests,
        p_window_seconds: limit.windowSeconds,
      },
    );

    if (rateLimitError) {
      // A broken counter must not block legitimate subscriptions.
      log.error("Newsletter subscribe rate limit check failed", rateLimitError);
    } else if (allowed === false) {
      log.warn("Rate limited newsletter subscribe attempt", { clientIp: input.clientIp });
      return { ok: false, error: "rate_limited" };
    }
  }

  let requesterUserId: string | null = null;
  let requesterEmail: string | null = null;
  if (input.accessToken && context.getUserFromToken) {
    const user = await context.getUserFromToken(input.accessToken);
    requesterUserId = user?.id ?? null;
    requesterEmail = normalizeEmail(user?.email) || null;
  }

  const { data: matchingProfile } = await selectFrom(
    context,
    "profiles",
    "id, name, preferred_language",
  )
    .eq("email", email)
    .maybeSingle();

  const { data: existingSubscriber, error: lookupError } = await lookupSubscriber(
    context,
    email,
    matchingProfile?.id ?? null,
  );

  if (lookupError) {
    log.error("Failed to load newsletter subscriber", lookupError);
    return { ok: false, error: "failed" };
  }

  const { data: suppressedEmail, error: suppressionLookupError } = await selectFrom(
    context,
    "suppressedEmails",
    "email, reason",
  )
    .eq("email", email)
    .maybeSingle();

  if (suppressionLookupError) {
    log.error("Failed to load suppression status", suppressionLookupError);
    return { ok: false, error: "failed" };
  }

  const isAuthenticatedOwnEmail = requesterUserId !== null && requesterEmail === email;

  // Someone else's already-subscribed address: answer success without touching
  // anything, so the response cannot confirm the address is on the list.
  if (!isAuthenticatedOwnEmail && Boolean(existingSubscriber?.subscribed)) {
    return { ok: true, outcome: "ignored" };
  }

  const activateDirectly = async (): Promise<SubscribeResult> => {
    try {
      await activateNewsletterSubscription(context, {
        email,
        profileId: matchingProfile?.id ?? existingSubscriber?.profile_id ?? requesterUserId,
        preferredLanguage: matchingProfile?.preferred_language ?? preferredLanguage,
        recipientName: matchingProfile?.name ?? null,
        source,
        markAllConfirmationTokensUsed: true,
      });
      return { ok: true, outcome: "activated" };
    } catch (error) {
      log.error("Failed to activate newsletter subscription", error);
      return { ok: false, error: "failed" };
    }
  };

  // The signed-in owner of the address has already proven control of it; a
  // confirmation round-trip would only add friction.
  if (isAuthenticatedOwnEmail) {
    return activateDirectly();
  }

  const { data: confirmationAutomationRow, error: automationLookupError } = await selectFrom(
    context,
    "systemAutomations",
  )
    .eq("key", AUTOMATION_CONFIRMATION)
    .maybeSingle();

  if (automationLookupError) {
    if (isMissingSupabaseResourceError(automationLookupError)) {
      return activateDirectly();
    }
    log.error("Failed to load system automation settings", automationLookupError);
    return { ok: false, error: "failed" };
  }

  const confirmationAutomation = normalizeSystemAutomation(
    confirmationAutomationRow,
    AUTOMATION_CONFIRMATION,
    context.automationDefaults,
  );

  if (!confirmationAutomation.enabled) {
    return activateDirectly();
  }

  const cooldownMinutes = automationNumber(
    confirmationAutomation,
    "resend_cooldown_minutes",
    context.automationDefaults,
  );

  const { data: existingToken, error: tokenLookupError } = await selectFrom(
    context,
    "confirmationTokens",
  )
    .eq("email", email)
    .maybeSingle();

  if (tokenLookupError) {
    if (isMissingSupabaseResourceError(tokenLookupError)) {
      return activateDirectly();
    }
    log.error("Failed to load newsletter confirmation token", tokenLookupError);
    return { ok: false, error: "failed" };
  }

  const now = contextNow(context);
  const lastSentAt = existingToken?.last_sent_at ? new Date(existingToken.last_sent_at) : null;
  const withinCooldown =
    lastSentAt !== null && now.getTime() - lastSentAt.getTime() < cooldownMinutes * 60_000;

  const tokenLanguage = matchingProfile?.preferred_language ?? preferredLanguage;

  let token = existingToken?.token ?? contextToken(context);
  let createdAt = existingToken?.created_at ?? now.toISOString();
  let lastSentAtValue = existingToken?.last_sent_at ?? now.toISOString();

  // A used token, or an address that had opted out, starts a fresh window: the
  // old link must not be replayable and the TTL is measured from now.
  if (existingToken?.used_at || suppressedEmail?.reason === "unsubscribe") {
    token = contextToken(context);
    createdAt = now.toISOString();
    lastSentAtValue = now.toISOString();
  }

  const tokenPayload = {
    email,
    token,
    profile_id: matchingProfile?.id ?? existingSubscriber?.profile_id ?? null,
    preferred_language: tokenLanguage,
    source,
    created_at: createdAt,
    last_sent_at: withinCooldown ? lastSentAtValue : now.toISOString(),
    used_at: null,
  };

  const { error: tokenMutationError } = await (existingToken
    ? updateIn(context, "confirmationTokens", tokenPayload).eq("id", existingToken.id)
    : insertInto(context, "confirmationTokens", tokenPayload));

  if (tokenMutationError) {
    if (isMissingSupabaseResourceError(tokenMutationError)) {
      return activateDirectly();
    }
    log.error("Failed to save newsletter confirmation token", tokenMutationError);
    return { ok: false, error: "failed" };
  }

  if (withinCooldown) {
    return { ok: true, outcome: "confirmation_throttled" };
  }

  try {
    await requireTemplateSender(context)({
      templateName: "newsletter-subscription-confirmation",
      recipientEmail: email,
      // Unique per send, not per token: after the cooldown the same token is
      // legitimately re-sent, and a stable key would make the provider
      // deduplicate the retry away.
      idempotencyKey: `newsletter-subscription-confirmation:${email}:${contextUUID(context)}`,
      templateData: {
        language: tokenLanguage,
        recipientName: matchingProfile?.name ?? null,
        confirmationUrl: config.confirmUrl(token),
      },
    });

    await upsertInto(context, "systemAutomations", {
      key: confirmationAutomation.key,
      enabled: confirmationAutomation.enabled,
      config: confirmationAutomation.config,
      last_run_at: now.toISOString(),
      last_sent_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
  } catch (error) {
    // The token is stored; the person can retry. Surfacing the failure here
    // would tell an enumerator that this address reached the send step.
    log.error("Failed to send newsletter confirmation email", error);
  }

  return { ok: true, outcome: "confirmation_sent" };
}

/**
 * Two separate queries instead of one `.or()` built by concatenation: values
 * interpolated into a PostgREST filter are not parameterized, so an address
 * containing filter metacharacters could otherwise alter the condition.
 */
async function lookupSubscriber(
  context: NewsletterContext,
  email: string,
  profileId: string | null,
): Promise<{ data: { id: string; subscribed: boolean; profile_id: string | null } | null; error: unknown }> {
  const byEmail = await selectFrom(context, "subscribers", "id, subscribed, profile_id")
    .eq("email", email)
    .limit(1)
    .maybeSingle();

  if (byEmail.error || byEmail.data || !profileId) {
    return byEmail;
  }

  return selectFrom(context, "subscribers", "id, subscribed, profile_id")
    .eq("profile_id", profileId)
    .limit(1)
    .maybeSingle();
}
