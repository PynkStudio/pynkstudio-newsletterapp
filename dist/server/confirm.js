/**
 * Double opt-in confirmation.
 *
 * Two operations on the same token: `inspect` for the landing page (so it can
 * render "already confirmed" or "expired" before anyone clicks), and `confirm`
 * for the action itself.
 */
import { AUTOMATION_CONFIRMATION, automationNumber, normalizeSystemAutomation, } from "../core/automations.js";
import { normalizeLanguage } from "../core/language.js";
import { activateNewsletterSubscription } from "./activation.js";
import { contextLogger, contextNow } from "./context.js";
async function loadToken(context, token) {
    const { config, db } = context;
    const [{ data: row, error }, { data: automationRow }] = await Promise.all([
        db.from(config.tables.confirmationTokens).select("*").eq("token", token).maybeSingle(),
        db
            .from(config.tables.systemAutomations)
            .select("*")
            .eq("key", AUTOMATION_CONFIRMATION)
            .maybeSingle(),
    ]);
    if (error || !row)
        return null;
    const ttlHours = automationNumber(normalizeSystemAutomation(automationRow, AUTOMATION_CONFIRMATION, context.automationDefaults), "token_ttl_hours", context.automationDefaults);
    const ageMs = contextNow(context).getTime() - new Date(row.created_at).getTime();
    return {
        ...row,
        expired: ageMs > ttlHours * 3_600_000,
        language: normalizeLanguage(config, row.preferred_language),
    };
}
/** Read-only check used by the confirmation page before it acts. */
export async function inspectConfirmationToken(context, token) {
    const row = await loadToken(context, token);
    if (!row)
        return null;
    return {
        valid: !row.used_at && !row.expired,
        alreadyConfirmed: Boolean(row.used_at),
        expired: row.expired,
        email: row.email,
        language: row.language,
    };
}
export async function confirmNewsletterSubscription(context, token) {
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
    }
    catch (error) {
        log.error("Failed to activate newsletter subscription on confirmation", error);
        return { ok: false, error: "failed" };
    }
    return { ok: true, alreadyConfirmed: false, email: row.email, language: row.language };
}
//# sourceMappingURL=confirm.js.map