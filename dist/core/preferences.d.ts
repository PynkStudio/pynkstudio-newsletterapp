/**
 * Per-address notification switches.
 *
 * The set is intentionally open: hosts add channels through
 * `extraBooleanPreferences`, and every unknown key is preserved on
 * normalization so one project's push categories are not wiped by another's.
 */
export type EngagementNotificationFrequency = "instant" | "daily" | "weekly" | "monthly" | "none";
export declare const ENGAGEMENT_NOTIFICATION_FREQUENCIES: readonly EngagementNotificationFrequency[];
/**
 * Channels the newsletter runtime itself reasons about. Anything else a host
 * stores on the same row (push categories, product notifications) rides along
 * untouched.
 */
export type NewsletterPreferences = {
    /** Campaigns and automations. */
    newsletter_enabled: boolean;
    /** Periodic digest. */
    digest_enabled: boolean;
    /** Per-story publication notices. */
    story_notifications_enabled: boolean;
    /** Per-article publication notices. */
    article_notifications_enabled: boolean;
    like_notifications_frequency: EngagementNotificationFrequency;
    comment_notifications_frequency: EngagementNotificationFrequency;
} & Record<string, unknown>;
export declare const DEFAULT_NEWSLETTER_PREFERENCES: NewsletterPreferences;
export declare function normalizeEngagementFrequency(value: unknown, fallback: EngagementNotificationFrequency): EngagementNotificationFrequency;
export type PreferenceDefaults = Partial<NewsletterPreferences> & Record<string, unknown>;
/**
 * Coerces a partial row into a complete preference set.
 *
 * `defaults` lets a host declare its own boolean channels (e.g. `push_mail_enabled: true`)
 * so a missing column reads as opted-in rather than as `undefined`.
 */
export declare function normalizeNewsletterPreferences(value?: Partial<NewsletterPreferences> | null, defaults?: PreferenceDefaults): NewsletterPreferences;
/**
 * True while any email channel is still on. When this goes false the address is
 * suppressed globally — that is the difference between "stop the newsletter"
 * and "stop writing to me".
 */
export declare function hasAnyEmailNotificationsEnabled(preferences: NewsletterPreferences): boolean;
/** True while the address should still appear in the subscriber list. */
export declare function hasAnyNewsletterNotificationsEnabled(preferences: NewsletterPreferences): boolean;
/** Columns selected when loading a preference row. */
export declare function preferenceColumns(extraColumns?: readonly string[]): string;
//# sourceMappingURL=preferences.d.ts.map