/**
 * Token-based unsubscribe, serving two very different callers.
 *
 * A mailbox provider POSTs `List-Unsubscribe=One-Click` (RFC 8058) with no
 * human involved: that has to turn everything off immediately. A person
 * arriving on the preference centre gets to choose which channels to keep and
 * to leave a reason. Both go through the same token so the audit trail is one
 * table.
 */
import {
  hasAnyEmailNotificationsEnabled,
  hasAnyNewsletterNotificationsEnabled,
  normalizeNewsletterPreferences,
  preferenceColumns,
  type EngagementNotificationFrequency,
  type NewsletterPreferences,
} from "../core/preferences.js";
import { normalizeLanguage } from "../core/language.js";
import { normalizeEmail } from "../core/email-address.js";
import { applySuppression } from "./my-subscription.js";
import { contextLogger, contextNow, type NewsletterContext } from "./context.js";

export type UnsubscribeTokenState = {
  valid: true;
  email: string;
  context: string | null;
  language: string;
  preferences: NewsletterPreferences;
  /** Lets the page offer "also stop following N stories". */
  storySubscriptionCount: number;
  globallySuppressed: boolean;
};

export type UnsubscribeInput = {
  token: string;
  /** True for the provider's automated one-click POST. */
  oneClick?: boolean;
  /** Partial preference patch from the preference centre. Ignored on one-click. */
  preferences?: Partial<NewsletterPreferences> | null;
  reasonCode?: unknown;
  reasonText?: unknown;
  source?: unknown;
  /** Opaque origin marker, e.g. `newsletter:<message id>`. */
  messageContext?: string | null;
};

export type UnsubscribeResult =
  | {
      ok: true;
      email: string;
      preferences: NewsletterPreferences;
      globallySuppressed: boolean;
    }
  | { ok: false; error: "not_found" | "failed" };

type TokenRecord = { id: string; email: string };

async function loadUnsubscribeToken(
  context: NewsletterContext,
  token: string,
): Promise<TokenRecord | null> {
  const { data, error } = await context.db
    .from(context.config.tables.unsubscribeTokens)
    .select("*")
    .eq("token", token)
    .maybeSingle();

  if (error || !data) return null;
  return data as TokenRecord;
}

/** Loads everything the preference centre renders, without changing anything. */
export async function inspectUnsubscribeToken(
  context: NewsletterContext,
  token: string,
  messageContext: string | null = null,
): Promise<UnsubscribeTokenState | null> {
  const record = await loadUnsubscribeToken(context, token);
  if (!record) return null;

  const email = normalizeEmail(record.email);
  const { preferences, profile, suppression, storySubscriptionCount } = await loadState(
    context,
    email,
  );

  return {
    valid: true,
    email,
    context: messageContext,
    language: normalizeLanguage(context.config, profile?.preferred_language ?? null),
    preferences,
    storySubscriptionCount,
    globallySuppressed: Boolean(suppression),
  };
}

export async function applyUnsubscribe(
  context: NewsletterContext,
  input: UnsubscribeInput,
): Promise<UnsubscribeResult> {
  const { config, db } = context;
  const { tables } = config;
  const log = contextLogger(context);

  const record = await loadUnsubscribeToken(context, input.token);
  if (!record) {
    return { ok: false, error: "not_found" };
  }

  const email = normalizeEmail(record.email);
  const { preferences: currentPreferences, profile, existingSubscriber } = await loadState(
    context,
    email,
  );
  const language = normalizeLanguage(config, profile?.preferred_language ?? null);

  // One-click has no UI to express nuance, so it means "all of it, now".
  const nextPreferences = input.oneClick
    ? normalizeNewsletterPreferences(
        {
          ...currentPreferences,
          newsletter_enabled: false,
          digest_enabled: false,
          story_notifications_enabled: false,
        },
        context.preferenceDefaults,
      )
    : normalizeNewsletterPreferences(
        { ...currentPreferences, ...sanitizePreferencePatch(input.preferences) },
        context.preferenceDefaults,
      );

  const previousNewsletterEnabled = hasAnyNewsletterNotificationsEnabled(currentPreferences);
  const nextNewsletterEnabled = hasAnyNewsletterNotificationsEnabled(nextPreferences);
  const preferencesChanged =
    currentPreferences.newsletter_enabled !== nextPreferences.newsletter_enabled ||
    currentPreferences.digest_enabled !== nextPreferences.digest_enabled ||
    currentPreferences.story_notifications_enabled !== nextPreferences.story_notifications_enabled;
  const shouldGloballySuppress = !hasAnyEmailNotificationsEnabled(nextPreferences);

  const reasonCode = input.oneClick
    ? "mailbox_one_click"
    : parseReasonCode(input.reasonCode);
  const reasonText = parseReasonText(input.reasonText);
  const source = input.oneClick
    ? "mailbox_one_click"
    : typeof input.source === "string" && input.source.trim()
      ? input.source.trim().slice(0, 64)
      : "preferences_page";

  const now = contextNow(context).toISOString();

  const { error: preferenceError } = await db
    .from(tables.preferences)
    .upsert({ email, ...nextPreferences, updated_at: now });

  if (preferenceError) {
    log.error("Failed to save email notification preferences", preferenceError);
    return { ok: false, error: "failed" };
  }

  const suppressionError = await applySuppression(context, {
    email,
    suppress: shouldGloballySuppress,
    metadata: { source, context: input.messageContext ?? null, preferences: nextPreferences },
  });

  if (suppressionError) {
    log.error("Failed to update suppression on unsubscribe", suppressionError);
    return { ok: false, error: "failed" };
  }

  const subscriberPayload = {
    email,
    profile_id: profile?.id ?? null,
    preferred_language: existingSubscriber?.preferred_language ?? language,
    subscribed: nextNewsletterEnabled,
    source,
    unsubscribed_at: nextNewsletterEnabled ? null : now,
  };

  if (existingSubscriber) {
    const { error } = await db.from(tables.subscribers).update(subscriberPayload).eq("email", email);
    if (error) {
      log.error("Failed to update newsletter subscriber after unsubscribe", { error, email });
    }
  } else if (nextNewsletterEnabled) {
    // Only insert when the outcome is "subscribed": an unsubscribe must never
    // create a row for an address that was never on the list.
    const { error } = await db.from(tables.subscribers).insert(subscriberPayload);
    if (error) {
      log.error("Failed to insert newsletter subscriber after unsubscribe", { error, email });
    }
  }

  if (previousNewsletterEnabled !== nextNewsletterEnabled) {
    const { data: subscriber } = await db
      .from(tables.subscribers)
      .select("id")
      .eq("email", email)
      .maybeSingle();

    const { error: eventError } = await db.from(tables.events).insert({
      subscriber_id: subscriber?.id ?? null,
      email,
      event_type: nextNewsletterEnabled ? "subscribed" : "unsubscribed",
      preferred_language: language,
      occurred_at: now,
    });

    if (eventError) {
      log.error("Failed to record newsletter unsubscribe event", eventError);
    }
  }

  if (reasonCode || reasonText || input.oneClick || preferencesChanged) {
    const { error: feedbackError } = await db.from(tables.unsubscribeFeedback).insert({
      email,
      profile_id: profile?.id ?? null,
      source,
      reason_code: reasonCode,
      reason_text: reasonText,
      unsubscribe_scope: nextPreferences,
      message_context: {
        context: input.messageContext ?? null,
        token_id: record.id,
        mailbox_one_click: Boolean(input.oneClick),
      },
    });

    if (feedbackError) {
      log.error("Failed to record unsubscribe feedback", feedbackError);
    }
  }

  await db.from(tables.unsubscribeTokens).update({ used_at: now }).eq("id", record.id);

  return { ok: true, email, preferences: nextPreferences, globallySuppressed: shouldGloballySuppress };
}

/**
 * Returns a live unsubscribe token for an address, minting one if needed.
 *
 * The token is stable while unused so every message to the same person carries
 * the same `List-Unsubscribe` URL; once burned, the next send rotates it.
 */
export async function ensureUnsubscribeToken(
  context: NewsletterContext,
  email: string,
): Promise<string> {
  const { db, config } = context;
  const normalizedEmail = normalizeEmail(email);

  const { data: existing, error: lookupError } = await db
    .from(config.tables.unsubscribeTokens)
    .select("id, token, used_at")
    .eq("email", normalizedEmail)
    .maybeSingle();

  if (lookupError) throw lookupError;

  if (existing && !existing.used_at) {
    return existing.token;
  }

  const token = (context.randomUUID ? context.randomUUID() : crypto.randomUUID()).replaceAll("-", "");

  if (existing) {
    const { error } = await db
      .from(config.tables.unsubscribeTokens)
      .update({ token, used_at: null })
      .eq("id", existing.id);
    if (error) throw error;
    return token;
  }

  const { error } = await db
    .from(config.tables.unsubscribeTokens)
    .insert({ email: normalizedEmail, token, used_at: null });
  if (error) throw error;

  return token;
}

async function loadState(context: NewsletterContext, email: string) {
  const { config, db } = context;
  const { tables } = config;

  const [{ data: preferenceRow }, { data: profile }, { data: suppression }] = await Promise.all([
    db
      .from(tables.preferences)
      .select(preferenceColumns(context.preferenceColumns))
      .eq("email", email)
      .maybeSingle(),
    db.from(tables.profiles).select("id, preferred_language").eq("email", email).maybeSingle(),
    db.from(tables.suppressedEmails).select("reason").eq("email", email).maybeSingle(),
  ]);

  const { data: existingSubscriber } = await db
    .from(tables.subscribers)
    .select("id, preferred_language")
    .eq("email", email)
    .maybeSingle();

  const { count } = profile?.id
    ? await db
        .from(tables.storySubscriptions)
        .select("id", { count: "exact", head: true })
        .eq("profile_id", profile.id)
    : { count: 0 };

  return {
    preferences: normalizeNewsletterPreferences(preferenceRow, context.preferenceDefaults),
    profile,
    suppression,
    existingSubscriber,
    storySubscriptionCount: count ?? 0,
  };
}

/**
 * Accepts only the channels the preference centre is allowed to change, in
 * either snake_case or camelCase. Anything else on the request body is dropped
 * rather than merged into the stored row.
 */
function sanitizePreferencePatch(
  value: Partial<NewsletterPreferences> | null | undefined,
): Partial<NewsletterPreferences> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const input = value as Record<string, unknown>;
  const readBoolean = (snake: string, camel: string): boolean | undefined => {
    if (typeof input[snake] === "boolean") return input[snake] as boolean;
    if (typeof input[camel] === "boolean") return input[camel] as boolean;
    return undefined;
  };
  // Passed through as-is: `normalizeNewsletterPreferences` validates it, so an
  // unrecognised value falls back to the default frequency instead of silently
  // reading as "never notify me".
  const readFrequency = (
    snake: string,
    camel: string,
  ): EngagementNotificationFrequency | undefined => {
    const raw = input[snake] ?? input[camel];
    if (typeof raw !== "string") return undefined;
    return raw as EngagementNotificationFrequency;
  };

  const patch: Partial<NewsletterPreferences> = {};
  const newsletterEnabled = readBoolean("newsletter_enabled", "newsletterEnabled");
  const digestEnabled = readBoolean("digest_enabled", "digestEnabled");
  const storyEnabled = readBoolean("story_notifications_enabled", "storyNotificationsEnabled");
  const likeFrequency = readFrequency("like_notifications_frequency", "likeNotificationsFrequency");
  const commentFrequency = readFrequency(
    "comment_notifications_frequency",
    "commentNotificationsFrequency",
  );

  if (newsletterEnabled !== undefined) patch.newsletter_enabled = newsletterEnabled;
  if (digestEnabled !== undefined) patch.digest_enabled = digestEnabled;
  if (storyEnabled !== undefined) patch.story_notifications_enabled = storyEnabled;
  if (likeFrequency !== undefined) patch.like_notifications_frequency = likeFrequency;
  if (commentFrequency !== undefined) patch.comment_notifications_frequency = commentFrequency;

  return patch;
}

function parseReasonCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized ? normalized.slice(0, 64) : null;
}

function parseReasonText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, 1000) : null;
}
