/**
 * Provider feedback: hard bounces, spam complaints and mailbox-level opt-outs.
 *
 * Unlike a user-driven unsubscribe this is a verdict about the address itself,
 * so it turns every email channel off and writes a suppression row that a later
 * re-subscribe does not clear. Every step is idempotent because delivery
 * webhooks retry.
 */
import { normalizeEmail, redactEmail } from "../core/email-address.js";
import { contextLogger, contextNow, type NewsletterContext } from "./context.js";
import type { SuppressionReason } from "./rows.js";

export type SuppressionEvent = {
  email: string;
  reason: SuppressionReason;
  /** Provider message id, when the event can be traced to one send. */
  messageId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type SuppressionResult = { ok: true } | { ok: false; error: "invalid_payload" | "failed" };

/** Parses a provider webhook body, accepting both bare and `{ data: … }` envelopes. */
export function parseSuppressionEvent(body: unknown): SuppressionEvent | null {
  const parsed = typeof body === "string" ? safeParse(body) : body;
  if (!parsed || typeof parsed !== "object") return null;

  const envelope = parsed as Record<string, unknown>;
  const data = (
    envelope.data && typeof envelope.data === "object" ? envelope.data : envelope
  ) as Record<string, unknown>;

  const email = normalizeEmail(data.email);
  const reason = data.reason;

  if (!email || (reason !== "bounce" && reason !== "complaint" && reason !== "unsubscribe")) {
    return null;
  }

  return {
    email,
    reason,
    messageId: typeof data.message_id === "string" ? data.message_id : null,
    metadata:
      data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
        ? (data.metadata as Record<string, unknown>)
        : null,
  };
}

export async function applySuppressionEvent(
  context: NewsletterContext,
  event: SuppressionEvent,
): Promise<SuppressionResult> {
  const { config, db } = context;
  const { tables } = config;
  const log = contextLogger(context);

  const email = normalizeEmail(event.email);
  const now = contextNow(context).toISOString();

  const { error: suppressError } = await db.from(tables.suppressedEmails).upsert(
    { email, reason: event.reason, metadata: event.metadata ?? null },
    { onConflict: "email" },
  );

  // The only fatal step: if the address is not recorded as suppressed we would
  // keep sending to it.
  if (suppressError) {
    log.error("Failed to upsert suppressed email", {
      error: suppressError,
      email: redactEmail(email),
    });
    return { ok: false, error: "failed" };
  }

  const disabledPreferences = {
    newsletter_enabled: false,
    digest_enabled: false,
    story_notifications_enabled: false,
    like_notifications_frequency: "none",
    comment_notifications_frequency: "none",
  };

  const { error: preferenceError } = await db
    .from(tables.preferences)
    .upsert({ email, ...disabledPreferences, updated_at: now });

  if (preferenceError) {
    log.warn("Failed to update email notification preferences after suppression", {
      error: preferenceError,
      email: redactEmail(email),
    });
  }

  const { data: subscriber } = await db
    .from(tables.subscribers)
    .select("id")
    .eq("email", email)
    .maybeSingle();

  const { error: subscriberUpdateError } = await db
    .from(tables.subscribers)
    .update({
      subscribed: false,
      source: `suppression:${event.reason}`,
      unsubscribed_at: now,
    })
    .eq("email", email);

  if (subscriberUpdateError) {
    log.warn("Failed to update newsletter subscriber after suppression", {
      error: subscriberUpdateError,
    });
  }

  // Bounces and complaints are delivery facts, not opt-out intent, so only a
  // real unsubscribe feeds the event stream and the feedback report.
  if (event.reason === "unsubscribe") {
    const { error: eventError } = await db.from(tables.events).insert({
      subscriber_id: subscriber?.id ?? null,
      email,
      event_type: "unsubscribed",
      preferred_language: null,
      occurred_at: now,
    });

    if (eventError) {
      log.warn("Failed to record unsubscribe event from suppression webhook", { error: eventError });
    }

    const { error: feedbackError } = await db.from(tables.unsubscribeFeedback).insert({
      email,
      profile_id: null,
      source: "suppression_webhook",
      reason_code: "mailbox_provider_unsubscribe",
      reason_text: null,
      unsubscribe_scope: disabledPreferences,
      message_context: event.metadata ?? null,
    });

    if (feedbackError) {
      log.warn("Failed to record suppression unsubscribe feedback", { error: feedbackError });
    }
  }

  // Appended, never updated: the send log is the audit trail of what the
  // provider told us and when.
  const { error: insertError } = await db.from(tables.sendLog).insert({
    message_id: event.messageId ?? null,
    template_name: "system",
    recipient_email: email,
    status: suppressionStatus(event.reason),
    error_message: suppressionMessage(event.reason),
    metadata: event.metadata ?? null,
  });

  if (insertError) {
    log.warn("Failed to insert suppression send-log entry", { error: insertError });
  }

  return { ok: true };
}

function suppressionStatus(reason: SuppressionReason): "bounced" | "complained" | "suppressed" {
  switch (reason) {
    case "bounce":
      return "bounced";
    case "complaint":
      return "complained";
    default:
      return "suppressed";
  }
}

function suppressionMessage(reason: SuppressionReason): string {
  switch (reason) {
    case "bounce":
      return "Permanent bounce — email address is invalid or rejected";
    case "complaint":
      return "Spam complaint — recipient marked email as spam";
    default:
      return "Recipient unsubscribed";
  }
}

function safeParse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
