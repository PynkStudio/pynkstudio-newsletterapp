/**
 * The always-on automations the runtime owns, stored one row per key so an
 * operator can disable or retime them without a deploy.
 *
 * Hosts may register extra keys of their own; unknown keys normalize against a
 * neutral enabled/empty-config default rather than throwing.
 */
/** Double opt-in confirmation email. */
export const AUTOMATION_CONFIRMATION = "newsletter-confirmation";
/** One-off welcome after a subscription is activated. */
export const AUTOMATION_WELCOME = "newsletter-welcome";
/** Recurring digest of recently published content. */
export const AUTOMATION_WEEKLY_DIGEST = "newsletter-weekly-digest";
export const DEFAULT_SYSTEM_AUTOMATIONS = {
    [AUTOMATION_CONFIRMATION]: {
        key: AUTOMATION_CONFIRMATION,
        enabled: true,
        config: {
            resend_cooldown_minutes: 15,
            token_ttl_hours: 72,
        },
        last_run_at: null,
        last_sent_at: null,
    },
    [AUTOMATION_WELCOME]: {
        key: AUTOMATION_WELCOME,
        enabled: true,
        config: {},
        last_run_at: null,
        last_sent_at: null,
    },
    [AUTOMATION_WEEKLY_DIGEST]: {
        key: AUTOMATION_WEEKLY_DIGEST,
        enabled: true,
        config: {
            timezone: "UTC",
            weekday: 2,
            hour_local: 7,
            minute_local: 0,
        },
        last_run_at: null,
        last_sent_at: null,
    },
};
const NEUTRAL_DEFAULT = {
    enabled: true,
    config: {},
    last_run_at: null,
    last_sent_at: null,
};
/**
 * Host defaults layer *over* the built-ins, they do not replace them: a host
 * registering its own automation key, or retiming the digest, must not silently
 * drop the confirmation cooldown and token TTL.
 */
function resolveDefault(key, defaults) {
    return (defaults?.[key] ?? DEFAULT_SYSTEM_AUTOMATIONS[key] ?? { key, ...NEUTRAL_DEFAULT });
}
export function normalizeSystemAutomation(row, key, defaults) {
    const resolvedKey = row?.key ?? key;
    if (!resolvedKey) {
        throw new Error("Automation key is required");
    }
    const fallback = resolveDefault(resolvedKey, defaults);
    return {
        key: resolvedKey,
        enabled: typeof row?.enabled === "boolean" ? row.enabled : fallback.enabled,
        // Config is merged, not replaced: a row written before a new option existed
        // must still pick up that option's default.
        config: row?.config && typeof row.config === "object" && !Array.isArray(row.config)
            ? { ...fallback.config, ...row.config }
            : fallback.config,
        updated_at: row?.updated_at,
        last_run_at: typeof row?.last_run_at === "string" || row?.last_run_at === null
            ? row.last_run_at
            : fallback.last_run_at,
        last_sent_at: typeof row?.last_sent_at === "string" || row?.last_sent_at === null
            ? row.last_sent_at
            : fallback.last_sent_at,
    };
}
/** Reads a numeric option, falling back to the registered default. */
export function automationNumber(automation, option, defaults) {
    const value = automation.config[option];
    if (typeof value === "number" && Number.isFinite(value))
        return value;
    const fallback = resolveDefault(automation.key, defaults).config[option];
    if (typeof fallback === "number")
        return fallback;
    throw new Error(`Automation ${automation.key} has no numeric option "${option}"`);
}
/** Reads a string option, falling back to the registered default. */
export function automationString(automation, option, defaults) {
    const value = automation.config[option];
    if (typeof value === "string" && value.trim())
        return value;
    const fallback = resolveDefault(automation.key, defaults).config[option];
    if (typeof fallback === "string")
        return fallback;
    throw new Error(`Automation ${automation.key} has no string option "${option}"`);
}
//# sourceMappingURL=automations.js.map