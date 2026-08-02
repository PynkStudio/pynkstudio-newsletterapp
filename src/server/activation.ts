/**
 * The single path an address takes to become subscribed.
 *
 * Double opt-in confirmation, a verified user toggling the switch in their
 * profile, and the legacy no-confirmation fallback all land here, so opting in
 * always has the same side effects: preferences on, suppression cleared,
 * subscriber row upserted, a `subscribed` event recorded exactly once, pending
 * confirmation tokens burned, welcome email queued.
 */
import { isMissingSupabaseResourceError } from "../core/errors.js";
import { normalizeLanguage } from "../core/language.js";
import {
  hasAnyNewsletterNotificationsEnabled,
  normalizeNewsletterPreferences,
  preferenceColumns,
} from "../core/preferences.js";
import { AUTOMATION_WELCOME, normalizeSystemAutomation } from "../core/automations.js";
import {
  contextLogger,
  contextNow,
  contextUUID,
  requireTemplateSender,
  type NewsletterContext,
} from "./context.js";
import { normalizeEmail } from "../core/email-address.js";

export type ActivateSubscriptionInput = {
  email: string;
  profileId?: string | null;
  preferredLanguage?: string | null;
  recipientName?: string | null;
  source?: string | null;
  /** Burn this specific confirmation token. */
  confirmationTokenId?: string | null;
  /**
   * Burn every pending confirmation token for the address instead. Used when
   * the address was verified another way (an authenticated user opting in), so
   * an old confirmation link cannot be replayed afterwards.
   */
  markAllConfirmationTokensUsed?: boolean;
};

export type ActivateSubscriptionResult = {
  email: string;
  language: string;
  /** True when the address was already subscribed — no event, no welcome. */
  alreadySubscribed: boolean;
};

export async function activateNewsletterSubscription(
  context: NewsletterContext,
  input: ActivateSubscriptionInput,
): Promise<ActivateSubscriptionResult> {
  const { config, db } = context;
  const { tables } = config;
  const log = contextLogger(context);
  const email = normalizeEmail(input.email);

  const [
    { data: profile },
    { data: existingSubscriber },
    { data: preferenceRow, error: preferenceLookupError },
    { data: welcomeAutomationRow, error: welcomeAutomationError },
  ] = await Promise.all([
    db.from(tables.profiles).select("id, name, preferred_language").eq("email", email).maybeSingle(),
    db
      .from(tables.subscribers)
      .select("id, subscribed, profile_id")
      .eq("email", email)
      .maybeSingle(),
    db
      .from(tables.preferences)
      .select(preferenceColumns(context.preferenceColumns))
      .eq("email", email)
      .maybeSingle(),
    db.from(tables.systemAutomations).select("*").eq("key", AUTOMATION_WELCOME).maybeSingle(),
  ]);

  // A host that has not applied every migration yet still gets a working opt-in:
  // only a genuinely missing relation is tolerated, any other error is fatal.
  const preferencesTableAvailable = !isMissingSupabaseResourceError(preferenceLookupError);
  const automationsTableAvailable = !isMissingSupabaseResourceError(welcomeAutomationError);

  if (preferenceLookupError && preferencesTableAvailable) {
    throw new Error(
      `Failed to load email preferences for activation: ${describeError(preferenceLookupError)}`,
    );
  }

  if (welcomeAutomationError && automationsTableAvailable) {
    throw new Error(
      `Failed to load welcome automation for activation: ${describeError(welcomeAutomationError)}`,
    );
  }

  const language = normalizeLanguage(
    config,
    input.preferredLanguage ?? profile?.preferred_language,
  );
  const nextPreferences = normalizeNewsletterPreferences(
    {
      ...(preferenceRow ?? {}),
      newsletter_enabled: true,
      digest_enabled: true,
    },
    context.preferenceDefaults,
  );
  const now = contextNow(context).toISOString();
  const wasSubscribed = Boolean(existingSubscriber?.subscribed);

  if (preferencesTableAvailable) {
    const { error: preferenceError } = await db
      .from(tables.preferences)
      .upsert({ email, ...nextPreferences, updated_at: now });

    if (preferenceError && !isMissingSupabaseResourceError(preferenceError)) {
      throw new Error(
        `Failed to activate email preferences for ${email}: ${describeError(preferenceError)}`,
      );
    }
  }

  const subscriberPayload = {
    email,
    profile_id: input.profileId ?? profile?.id ?? existingSubscriber?.profile_id ?? null,
    subscribed: hasAnyNewsletterNotificationsEnabled(nextPreferences),
  };

  const { error: subscriberError } = await (existingSubscriber
    ? db.from(tables.subscribers).update(subscriberPayload).eq("id", existingSubscriber.id)
    : db.from(tables.subscribers).insert(subscriberPayload));

  if (subscriberError) {
    throw new Error(
      `Failed to activate newsletter subscriber for ${email}: ${describeError(subscriberError)}`,
    );
  }

  // Only the opt-out suppression is cleared. A bounce or a complaint is a
  // provider verdict about the address and survives a re-subscribe.
  const { error: suppressionError } = await db
    .from(tables.suppressedEmails)
    .delete()
    .eq("email", email)
    .eq("reason", "unsubscribe");

  if (suppressionError) {
    log.error("Failed to clear unsubscribe suppression on activation", suppressionError);
  }

  const subscriberId =
    existingSubscriber?.id ??
    (await db.from(tables.subscribers).select("id").eq("email", email).maybeSingle()).data?.id ??
    null;

  // Guarded by `wasSubscribed` so re-confirming an active subscription does not
  // re-trigger the on-subscribe automations.
  if (!wasSubscribed) {
    const { error: eventError } = await db.from(tables.events).insert({
      subscriber_id: subscriberId,
      email,
      event_type: "subscribed",
      preferred_language: input.preferredLanguage ?? profile?.preferred_language ?? language,
      occurred_at: now,
    });

    if (eventError) {
      log.error("Failed to record subscribe event on activation", eventError);
    }
  }

  await burnConfirmationTokens(context, email, now, input);

  const welcomeAutomation = automationsTableAvailable
    ? normalizeSystemAutomation(welcomeAutomationRow, AUTOMATION_WELCOME, context.automationDefaults)
    : normalizeSystemAutomation(null, AUTOMATION_WELCOME, context.automationDefaults);

  if (welcomeAutomation.enabled && !wasSubscribed) {
    try {
      await requireTemplateSender(context)({
        templateName: AUTOMATION_WELCOME,
        recipientEmail: email,
        idempotencyKey: `${AUTOMATION_WELCOME}:${email}:${contextUUID(context)}`,
        templateData: {
          language: input.preferredLanguage ?? profile?.preferred_language ?? language,
          recipientName: input.recipientName ?? profile?.name ?? null,
        },
      });

      if (automationsTableAvailable) {
        const { error: automationUpdateError } = await db
          .from(tables.systemAutomations)
          .upsert({
            key: welcomeAutomation.key,
            enabled: welcomeAutomation.enabled,
            config: welcomeAutomation.config,
            last_run_at: now,
            last_sent_at: now,
            updated_at: now,
          });

        if (automationUpdateError && !isMissingSupabaseResourceError(automationUpdateError)) {
          log.error(
            "Failed to update welcome automation timestamps after activation",
            automationUpdateError,
          );
        }
      }
    } catch (error) {
      // The subscription is already active; failing to greet is not a reason to
      // roll it back or to report failure to the caller.
      log.error("Failed to queue welcome email after activation", error);
    }
  }

  return { email, language, alreadySubscribed: wasSubscribed };
}

async function burnConfirmationTokens(
  context: NewsletterContext,
  email: string,
  now: string,
  input: ActivateSubscriptionInput,
): Promise<void> {
  const { db, config } = context;
  const log = contextLogger(context);

  const mutation = input.confirmationTokenId
    ? db
        .from(config.tables.confirmationTokens)
        .update({ used_at: now })
        .eq("id", input.confirmationTokenId)
    : input.markAllConfirmationTokensUsed
      ? db
          .from(config.tables.confirmationTokens)
          .update({ used_at: now })
          .eq("email", email)
          .is("used_at", null)
      : null;

  if (!mutation) return;

  const { error } = await mutation;
  if (error && !isMissingSupabaseResourceError(error)) {
    log.error("Failed to mark confirmation token as used", error);
  }
}

const describeError = (error: unknown): string => {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
};
