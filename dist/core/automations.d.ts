/**
 * The always-on automations the runtime owns, stored one row per key so an
 * operator can disable or retime them without a deploy.
 *
 * Hosts may register extra keys of their own; unknown keys normalize against a
 * neutral enabled/empty-config default rather than throwing.
 */
export type SystemAutomationRow = {
    key: string;
    enabled: boolean;
    config: Record<string, unknown>;
    updated_at?: string;
    /** Last time the scheduler looked at this automation. */
    last_run_at?: string | null;
    /** Last time it actually queued something — this is what gates re-sends. */
    last_sent_at?: string | null;
};
export type SystemAutomationDefaults = Record<string, SystemAutomationRow>;
/** Double opt-in confirmation email. */
export declare const AUTOMATION_CONFIRMATION = "newsletter-confirmation";
/** One-off welcome after a subscription is activated. */
export declare const AUTOMATION_WELCOME = "newsletter-welcome";
/** Recurring digest of recently published content. */
export declare const AUTOMATION_WEEKLY_DIGEST = "newsletter-weekly-digest";
export type WeeklyDigestConfig = {
    /** IANA zone the weekday/hour below are expressed in. */
    timezone: string;
    /** ISO weekday, 1 = Monday. */
    weekday: number;
    hour_local: number;
    minute_local: number;
};
export type ConfirmationConfig = {
    /** Minimum gap between two confirmation emails to the same address. */
    resend_cooldown_minutes: number;
    /** How long a confirmation link stays valid. */
    token_ttl_hours: number;
};
export declare const DEFAULT_SYSTEM_AUTOMATIONS: SystemAutomationDefaults;
export declare function normalizeSystemAutomation(row?: Partial<SystemAutomationRow> | null, key?: string, defaults?: SystemAutomationDefaults): SystemAutomationRow;
/** Reads a numeric option, falling back to the registered default. */
export declare function automationNumber(automation: SystemAutomationRow, option: string, defaults?: SystemAutomationDefaults): number;
/** Reads a string option, falling back to the registered default. */
export declare function automationString(automation: SystemAutomationRow, option: string, defaults?: SystemAutomationDefaults): string;
//# sourceMappingURL=automations.d.ts.map