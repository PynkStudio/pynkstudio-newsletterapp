/**
 * Double opt-in confirmation.
 *
 * Two operations on the same token: `inspect` for the landing page (so it can
 * render "already confirmed" or "expired" before anyone clicks), and `confirm`
 * for the action itself.
 */
import {
  AUTOMATION_CONFIRMATION,
  automationNumber,
  normalizeSystemAutomation,
} from "../core/automations.js";
import { normalizeLanguage } from "../core/language.js";
import { activateNewsletterSubscription } from "./activation.js";
import { contextLogger, contextNow, type NewsletterContext } from "./context.js";

export type ConfirmationTokenState = {
  valid: boolean;
  alreadyConfirmed: boolean;
  expired: boolean;
  email: string;
  language: string;
};

export type ConfirmResult =
  | { ok: true; alreadyConfirmed: boolean; email: string; language: string }
  | { ok: false; error: "not_found" | "expired" | "failed" };

type LoadedToken = {
  id: string;
  email: string;
  token: string;
  profile_id: string | null;
  preferred_language: string | null;
  source: string | null;
  created_at: string;
  used_at: string | null;
  expired: boolean;
  language: string;
};

async function loadToken(
  context: NewsletterContext,
  token: string,
): Promise<LoadedToken | null> {
  const { config, db } = context;

  const [{ data: row, error }, { data: automationRow }] = await Promise.all([
    db.from(config.tables.confirmationTokens).select("*").eq("token", token).maybeSingle(),
    db
      .from(config.tables.systemAutomations)
      .select("*")
      .eq("key", AUTOMATION_CONFIRMATION)
      .maybeSingle(),
  ]);

  if (error || !row) return null;

  const ttlHours = automationNumber(
    normalizeSystemAutomation(automationRow, AUTOMATION_CONFIRMATION, context.automationDefaults),
    "token_ttl_hours",
    context.automationDefaults,
  );

  const ageMs = contextNow(context).getTime() - new Date(row.created_at).getTime();

  return {
    ...row,
    expired: ageMs > ttlHours * 3_600_000,
    language: normalizeLanguage(config, row.preferred_language),
  };
}

/** Read-only check used by the confirmation page before it acts. */
export async function inspectConfirmationToken(
  context: NewsletterContext,
  token: string,
): Promise<ConfirmationTokenState | null> {
  const row = await loadToken(context, token);
  if (!row) return null;

  return {
    valid: !row.used_at && !row.expired,
    alreadyConfirmed: Boolean(row.used_at),
    expired: row.expired,
    email: row.email,
    language: row.language,
  };
}

export async function confirmNewsletterSubscription(
  context: NewsletterContext,
  token: string,
): Promise<ConfirmResult> {
  const log = contextLogger(context);
  const row = await loadToken(context, token);

  if (!row) {
    return { ok: false, error: "not_found" };
  }

  // Idempotent: a second click on the same link is a success, not an error —
  // mail clients prefetch links and people click twice.
  if (row.used_at) {
    return { ok: true, alreadyConfirmed: true, email: row.email, language: row.language };
  }

  if (row.expired) {
    return { ok: false, error: "expired" };
  }

  try {
    await activateNewsletterSubscription(context, {
      email: row.email,
      profileId: row.profile_id,
      preferredLanguage: row.preferred_language,
      source: row.source,
      confirmationTokenId: row.id,
    });
  } catch (error) {
    log.error("Failed to activate newsletter subscription on confirmation", error);
    return { ok: false, error: "failed" };
  }

  return { ok: true, alreadyConfirmed: false, email: row.email, language: row.language };
}
