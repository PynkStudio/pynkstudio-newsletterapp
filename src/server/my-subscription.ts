/**
 * Self-service subscription state for a signed-in user.
 *
 * Reading returns the current state; writing goes through
 * `activateNewsletterSubscription` when turning on, so the profile switch and
 * the double opt-in flow converge on the same side effects. Turning off is
 * handled here because it must not clear the address's other channels — that
 * distinction is what keeps "stop the newsletter" from meaning "never write to
 * me again".
 */
import {
  hasAnyEmailNotificationsEnabled,
  hasAnyNewsletterNotificationsEnabled,
  normalizeNewsletterPreferences,
  preferenceColumns,
  type NewsletterPreferences,
} from "../core/preferences.js";
import { isMissingSupabaseResourceError } from "../core/errors.js";
import { normalizeLanguage } from "../core/language.js";
import { normalizeEmail } from "../core/email-address.js";
import { activateNewsletterSubscription } from "./activation.js";
import { contextLogger, contextNow, type NewsletterContext } from "./context.js";

export type MySubscriptionState = {
  email: string;
  subscribed: boolean;
  preferences: NewsletterPreferences;
  /** True when the address is on the suppression list, not just opted out. */
  globallySuppressed: boolean;
};

export type MySubscriptionInput = {
  userId: string;
  userEmail: string;
  /** Omit to read the current state without changing it. */
  subscribed?: boolean;
  source?: unknown;
};

export type MySubscriptionResult =
  | ({ ok: true } & MySubscriptionState)
  | { ok: false; error: "failed" };

export async function updateMyNewsletterSubscription(
  context: NewsletterContext,
  input: MySubscriptionInput,
): Promise<MySubscriptionResult> {
  const { config, db } = context;
  const { tables } = config;
  const log = contextLogger(context);

  const email = normalizeEmail(input.userEmail);
  const source =
    typeof input.source === "string" && input.source.trim()
      ? input.source.trim().slice(0, 64)
      : "profile";

  const [
    { data: profile },
    { data: preferenceRow, error: preferenceLookupError },
    { data: existingSubscriber },
    { data: suppressionRow },
  ] = await Promise.all([
    db.from(tables.profiles).select("id, name, preferred_language").eq("id", input.userId).maybeSingle(),
    db
      .from(tables.preferences)
      .select(preferenceColumns(context.preferenceColumns))
      .eq("email", email)
      .maybeSingle(),
    db.from(tables.subscribers).select("id, subscribed, profile_id").eq("email", email).maybeSingle(),
    db
      .from(tables.suppressedEmails)
      .select("reason")
      .eq("email", email)
      .eq("reason", "unsubscribe")
      .maybeSingle(),
  ]);

  const preferencesTableAvailable = !isMissingSupabaseResourceError(preferenceLookupError);
  const currentPreferences = normalizeNewsletterPreferences(
    preferencesTableAvailable ? preferenceRow : null,
    context.preferenceDefaults,
  );
  // Before the preferences table exists the subscriber flag is the only source
  // of truth; afterwards the preferences row wins.
  const currentSubscribed = preferenceRow
    ? hasAnyNewsletterNotificationsEnabled(currentPreferences)
    : Boolean(existingSubscriber?.subscribed);

  if (typeof input.subscribed !== "boolean") {
    return {
      ok: true,
      email,
      subscribed: currentSubscribed,
      preferences: currentPreferences,
      globallySuppressed: Boolean(suppressionRow),
    };
  }

  if (input.subscribed) {
    try {
      const result = await activateNewsletterSubscription(context, {
        email,
        profileId: profile?.id ?? input.userId,
        preferredLanguage: profile?.preferred_language ?? null,
        recipientName: profile?.name ?? null,
        source,
        markAllConfirmationTokensUsed: true,
      });

      return {
        ok: true,
        email: result.email,
        subscribed: true,
        preferences: normalizeNewsletterPreferences(
          { ...currentPreferences, newsletter_enabled: true, digest_enabled: true },
          context.preferenceDefaults,
        ),
        globallySuppressed: false,
      };
    } catch (error) {
      log.error("Failed to activate own newsletter subscription", error);
      return { ok: false, error: "failed" };
    }
  }

  const nextPreferences = normalizeNewsletterPreferences(
    { ...currentPreferences, newsletter_enabled: false, digest_enabled: false },
    context.preferenceDefaults,
  );
  const previousNewsletterEnabled = hasAnyNewsletterNotificationsEnabled(currentPreferences);
  const shouldGloballySuppress = !hasAnyEmailNotificationsEnabled(nextPreferences);
  const now = contextNow(context).toISOString();

  if (preferencesTableAvailable) {
    const { error: preferenceError } = await db
      .from(tables.preferences)
      .upsert({ email, ...nextPreferences, updated_at: now });

    if (preferenceError && !isMissingSupabaseResourceError(preferenceError)) {
      log.error("Failed to update own email preferences", preferenceError);
      return { ok: false, error: "failed" };
    }
  }

  const suppressionError = await applySuppression(context, {
    email,
    suppress: shouldGloballySuppress,
    metadata: { source, preferences: nextPreferences },
  });

  if (suppressionError) {
    log.error("Failed to update suppression on own unsubscribe", suppressionError);
    return { ok: false, error: "failed" };
  }

  if (existingSubscriber?.id) {
    const { error: subscriberError } = await db
      .from(tables.subscribers)
      .update({
        profile_id: profile?.id ?? existingSubscriber.profile_id ?? input.userId,
        email,
        subscribed: false,
      })
      .eq("id", existingSubscriber.id);

    if (subscriberError) {
      log.error("Failed to update subscriber on own unsubscribe", subscriberError);
      return { ok: false, error: "failed" };
    }
  }

  if (previousNewsletterEnabled) {
    const { error: eventError } = await db.from(tables.events).insert({
      subscriber_id: existingSubscriber?.id ?? null,
      email,
      event_type: "unsubscribed",
      preferred_language: normalizeLanguage(config, profile?.preferred_language ?? null),
      occurred_at: now,
    });

    if (eventError) {
      log.error("Failed to record own unsubscribe event", eventError);
    }
  }

  return {
    ok: true,
    email,
    subscribed: false,
    preferences: nextPreferences,
    globallySuppressed: shouldGloballySuppress,
  };
}

/**
 * Adds or removes the opt-out suppression. Bounce and complaint rows are left
 * alone: those are provider verdicts, not user preferences.
 */
export async function applySuppression(
  context: NewsletterContext,
  input: { email: string; suppress: boolean; metadata?: Record<string, unknown> },
): Promise<unknown> {
  const table = context.config.tables.suppressedEmails;

  if (input.suppress) {
    const { error } = await context.db.from(table).upsert(
      {
        email: input.email,
        reason: "unsubscribe",
        metadata: input.metadata ?? null,
      },
      { onConflict: "email" },
    );
    return error;
  }

  const { error } = await context.db
    .from(table)
    .delete()
    .eq("email", input.email)
    .eq("reason", "unsubscribe");
  return error;
}
