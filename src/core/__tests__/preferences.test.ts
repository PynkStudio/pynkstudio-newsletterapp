import { describe, expect, it } from "vitest";
import {
  hasAnyEmailNotificationsEnabled,
  hasAnyNewsletterNotificationsEnabled,
  normalizeNewsletterPreferences,
  preferenceColumns,
} from "../preferences.js";
import {
  AUTOMATION_WEEKLY_DIGEST,
  automationNumber,
  automationString,
  normalizeSystemAutomation,
} from "../automations.js";
import { isValidEmail, normalizeEmail, redactEmail } from "../email-address.js";
import { isMissingSupabaseResourceError } from "../errors.js";
import { isWeeklyScheduleDue } from "../schedule.js";

describe("normalizeNewsletterPreferences", () => {
  it("treats a missing row as fully opted in", () => {
    const prefs = normalizeNewsletterPreferences(null);

    expect(prefs.newsletter_enabled).toBe(true);
    expect(prefs.digest_enabled).toBe(true);
    expect(prefs.like_notifications_frequency).toBe("instant");
  });

  it("keeps host channels the package knows nothing about", () => {
    const prefs = normalizeNewsletterPreferences(
      { push_mail_enabled: false } as never,
      { push_mail_enabled: true, push_voyage_admin_enabled: true },
    );

    expect(prefs.push_mail_enabled).toBe(false);
    expect(prefs.push_voyage_admin_enabled).toBe(true);
  });

  it("falls back to the default frequency for an unrecognised value", () => {
    const prefs = normalizeNewsletterPreferences({
      like_notifications_frequency: "hourly" as never,
    });

    expect(prefs.like_notifications_frequency).toBe("instant");
  });

  it("separates 'stop the newsletter' from 'stop writing to me'", () => {
    const newsletterOff = normalizeNewsletterPreferences({
      newsletter_enabled: false,
      digest_enabled: false,
    });

    expect(hasAnyNewsletterNotificationsEnabled(newsletterOff)).toBe(false);
    // Story notices and engagement mail are still on, so no global suppression.
    expect(hasAnyEmailNotificationsEnabled(newsletterOff)).toBe(true);

    const allOff = normalizeNewsletterPreferences({
      newsletter_enabled: false,
      digest_enabled: false,
      story_notifications_enabled: false,
      like_notifications_frequency: "none",
      comment_notifications_frequency: "none",
    });

    expect(hasAnyEmailNotificationsEnabled(allOff)).toBe(false);
  });

  it("includes host columns in the select list", () => {
    expect(preferenceColumns(["push_mail_enabled"])).toContain("push_mail_enabled");
    expect(preferenceColumns()).toContain("newsletter_enabled");
  });
});

describe("normalizeSystemAutomation", () => {
  it("merges stored config over defaults so new options appear on old rows", () => {
    const automation = normalizeSystemAutomation(
      { key: AUTOMATION_WEEKLY_DIGEST, config: { weekday: 5 } },
      AUTOMATION_WEEKLY_DIGEST,
    );

    expect(automationNumber(automation, "weekday")).toBe(5);
    expect(automationNumber(automation, "hour_local")).toBe(7);
    expect(automationString(automation, "timezone")).toBe("UTC");
  });

  it("normalizes an unregistered host key to enabled with empty config", () => {
    const automation = normalizeSystemAutomation(null, "host-specific");

    expect(automation).toMatchObject({ key: "host-specific", enabled: true, config: {} });
  });

  it("requires a key", () => {
    expect(() => normalizeSystemAutomation(null)).toThrow(/key is required/i);
  });
});

describe("isWeeklyScheduleDue", () => {
  const base = {
    timeZone: "UTC",
    weekday: 2,
    hourLocal: 7,
    minuteLocal: 0,
  };

  it("fires at or after the target time on the target weekday", () => {
    // 2026-08-04 is a Tuesday.
    expect(
      isWeeklyScheduleDue({ ...base, now: new Date("2026-08-04T07:00:00Z"), lastSentAt: null }),
    ).toBe(true);
    expect(
      isWeeklyScheduleDue({ ...base, now: new Date("2026-08-04T18:30:00Z"), lastSentAt: null }),
    ).toBe(true);
  });

  it("does not fire before the time, or on the wrong day", () => {
    expect(
      isWeeklyScheduleDue({ ...base, now: new Date("2026-08-04T06:59:00Z"), lastSentAt: null }),
    ).toBe(false);
    expect(
      isWeeklyScheduleDue({ ...base, now: new Date("2026-08-05T09:00:00Z"), lastSentAt: null }),
    ).toBe(false);
  });

  it("fires once per local day", () => {
    expect(
      isWeeklyScheduleDue({
        ...base,
        now: new Date("2026-08-04T09:00:00Z"),
        lastSentAt: "2026-08-04T07:05:00Z",
      }),
    ).toBe(false);

    expect(
      isWeeklyScheduleDue({
        ...base,
        now: new Date("2026-08-04T07:05:00Z"),
        lastSentAt: "2026-07-28T07:05:00Z",
      }),
    ).toBe(true);
  });

  it("evaluates the schedule in the operator's zone, not UTC", () => {
    // 06:30 UTC on Tuesday is already 08:30 in Rome, so a 07:00 local slot is due.
    expect(
      isWeeklyScheduleDue({
        ...base,
        timeZone: "Europe/Rome",
        now: new Date("2026-08-04T06:30:00Z"),
        lastSentAt: null,
      }),
    ).toBe(true);
  });
});

describe("email addresses", () => {
  it("rejects addresses carrying PostgREST filter metacharacters", () => {
    expect(isValidEmail("a,b@example.com")).toBe(false);
    expect(isValidEmail("a(b)@example.com")).toBe(false);
    expect(isValidEmail("a@example.com")).toBe(true);
    expect(isValidEmail("a.b+c@sub.example.co.uk")).toBe(true);
    expect(isValidEmail(`${"a".repeat(250)}@example.com`)).toBe(false);
  });

  it("normalizes and redacts", () => {
    expect(normalizeEmail("  A@Example.COM ")).toBe("a@example.com");
    expect(normalizeEmail(42)).toBe("");
    expect(redactEmail("massimo@example.com")).toBe("m***@example.com");
  });
});

describe("isMissingSupabaseResourceError", () => {
  it("matches only missing-relation failures", () => {
    expect(isMissingSupabaseResourceError({ code: "42P01" })).toBe(true);
    expect(isMissingSupabaseResourceError({ code: "PGRST205" })).toBe(true);
    expect(isMissingSupabaseResourceError({ status: 404 })).toBe(true);
    expect(
      isMissingSupabaseResourceError({ message: 'relation "x" does not exist' }),
    ).toBe(true);

    expect(isMissingSupabaseResourceError({ code: "23505" })).toBe(false);
    expect(isMissingSupabaseResourceError({ message: "permission denied" })).toBe(false);
    expect(isMissingSupabaseResourceError(null)).toBe(false);
  });
});

describe("host automation defaults", () => {
  it("layer over the built-ins instead of replacing them", () => {
    // A host registering its own key, or retiming the digest, must not lose the
    // confirmation cooldown and TTL that the package ships.
    const hostDefaults = {
      "story-new-article": {
        key: "story-new-article",
        enabled: true,
        config: {},
        last_run_at: null,
        last_sent_at: null,
      },
      [AUTOMATION_WEEKLY_DIGEST]: {
        key: AUTOMATION_WEEKLY_DIGEST,
        enabled: true,
        config: { timezone: "Europe/Rome", weekday: 2, hour_local: 7, minute_local: 0 },
        last_run_at: null,
        last_sent_at: null,
      },
    };

    const confirmation = normalizeSystemAutomation(null, "newsletter-confirmation", hostDefaults);
    expect(automationNumber(confirmation, "resend_cooldown_minutes", hostDefaults)).toBe(15);
    expect(automationNumber(confirmation, "token_ttl_hours", hostDefaults)).toBe(72);

    const digest = normalizeSystemAutomation(null, AUTOMATION_WEEKLY_DIGEST, hostDefaults);
    expect(automationString(digest, "timezone", hostDefaults)).toBe("Europe/Rome");
  });
});
