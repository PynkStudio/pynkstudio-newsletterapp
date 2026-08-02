/**
 * Per-address notification switches.
 *
 * The set is intentionally open: hosts add channels through
 * `extraBooleanPreferences`, and every unknown key is preserved on
 * normalization so one project's push categories are not wiped by another's.
 */

export type EngagementNotificationFrequency = "instant" | "daily" | "weekly" | "monthly" | "none";

export const ENGAGEMENT_NOTIFICATION_FREQUENCIES: readonly EngagementNotificationFrequency[] = [
  "instant",
  "daily",
  "weekly",
  "monthly",
  "none",
];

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

export const DEFAULT_NEWSLETTER_PREFERENCES: NewsletterPreferences = {
  newsletter_enabled: true,
  digest_enabled: true,
  story_notifications_enabled: true,
  article_notifications_enabled: true,
  like_notifications_frequency: "instant",
  comment_notifications_frequency: "instant",
};

export function normalizeEngagementFrequency(
  value: unknown,
  fallback: EngagementNotificationFrequency,
): EngagementNotificationFrequency {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().toLowerCase() as EngagementNotificationFrequency;
  return ENGAGEMENT_NOTIFICATION_FREQUENCIES.includes(normalized) ? normalized : fallback;
}

export type PreferenceDefaults = Partial<NewsletterPreferences> & Record<string, unknown>;

/**
 * Coerces a partial row into a complete preference set.
 *
 * `defaults` lets a host declare its own boolean channels (e.g. `push_mail_enabled: true`)
 * so a missing column reads as opted-in rather than as `undefined`.
 */
export function normalizeNewsletterPreferences(
  value?: Partial<NewsletterPreferences> | null,
  defaults: PreferenceDefaults = {},
): NewsletterPreferences {
  const merged: Record<string, unknown> = {
    ...DEFAULT_NEWSLETTER_PREFERENCES,
    ...defaults,
  };

  for (const [key, entry] of Object.entries(value ?? {})) {
    if (entry === undefined || entry === null) continue;
    merged[key] = entry;
  }

  for (const [key, fallback] of Object.entries(merged)) {
    if (typeof fallback === "boolean") {
      merged[key] = typeof merged[key] === "boolean" ? merged[key] : fallback;
    }
  }

  return {
    ...merged,
    like_notifications_frequency: normalizeEngagementFrequency(
      merged.like_notifications_frequency,
      DEFAULT_NEWSLETTER_PREFERENCES.like_notifications_frequency,
    ),
    comment_notifications_frequency: normalizeEngagementFrequency(
      merged.comment_notifications_frequency,
      DEFAULT_NEWSLETTER_PREFERENCES.comment_notifications_frequency,
    ),
  } as NewsletterPreferences;
}

/**
 * True while any email channel is still on. When this goes false the address is
 * suppressed globally — that is the difference between "stop the newsletter"
 * and "stop writing to me".
 */
export function hasAnyEmailNotificationsEnabled(preferences: NewsletterPreferences): boolean {
  return (
    preferences.newsletter_enabled ||
    preferences.digest_enabled ||
    preferences.story_notifications_enabled ||
    preferences.like_notifications_frequency !== "none" ||
    preferences.comment_notifications_frequency !== "none"
  );
}

/** True while the address should still appear in the subscriber list. */
export function hasAnyNewsletterNotificationsEnabled(preferences: NewsletterPreferences): boolean {
  return preferences.newsletter_enabled || preferences.digest_enabled;
}

/** Columns selected when loading a preference row. */
export function preferenceColumns(extraColumns: readonly string[] = []): string {
  return [...Object.keys(DEFAULT_NEWSLETTER_PREFERENCES), ...extraColumns].join(", ");
}
