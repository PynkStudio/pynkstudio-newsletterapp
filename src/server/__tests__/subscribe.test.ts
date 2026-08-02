import { describe, expect, it, vi } from "vitest";
import { resolveNewsletterConfig } from "../../core/config.js";
import { subscribeToNewsletter } from "../subscribe.js";
import { applyUnsubscribe } from "../unsubscribe.js";
import type { NewsletterContext, SendTemplateInput } from "../context.js";
import { FakeDb } from "./fake-db.js";

const config = resolveNewsletterConfig({
  siteUrl: "https://example.com",
  siteName: "Example",
  senderDomain: "mail.example.com",
});

function harness(
  seed: Record<string, Record<string, unknown>[]> = {},
  options: { rateLimited?: boolean; user?: { id: string; email: string } | null } = {},
) {
  const sent: SendTemplateInput[] = [];
  const db = new FakeDb(
    {
      profiles: [],
      newsletter_subscribers: [],
      suppressed_emails: [],
      newsletter_confirmation_tokens: [],
      newsletter_events: [],
      email_notification_preferences: [],
      email_unsubscribe_tokens: [],
      newsletter_unsubscribe_feedback: [],
      story_subscriptions: [],
      system_email_automations: [
        { key: "newsletter-confirmation", enabled: true, config: {} },
        { key: "newsletter-welcome", enabled: true, config: {} },
      ],
      ...seed,
    },
    {
      uniqueBy: { email_notification_preferences: ["email"], suppressed_emails: ["email"] },
      rpc: {
        consume_rate_limit: () => ({ data: !options.rateLimited, error: null }),
      },
    },
  );

  const context: NewsletterContext = {
    config,
    db,
    renderNewsletter: async () => ({ html: "" }),
    sendTemplate: async (input) => {
      sent.push(input);
    },
    getUserFromToken: async () => options.user ?? null,
    now: () => new Date("2026-08-04T10:00:00.000Z"),
    logger: { warn: vi.fn(), error: vi.fn() },
  };

  return { db, context, sent };
}

describe("subscribeToNewsletter", () => {
  it("requires a valid address and explicit consent", async () => {
    const { context } = harness();

    await expect(
      subscribeToNewsletter(context, { email: "nope", consent: true }),
    ).resolves.toEqual({ ok: false, error: "invalid_email" });

    await expect(
      subscribeToNewsletter(context, { email: "a@example.com", consent: "yes" }),
    ).resolves.toEqual({ ok: false, error: "consent_required" });
  });

  it("swallows a honeypot submission without touching the database", async () => {
    const { db, context, sent } = harness();

    const result = await subscribeToNewsletter(context, {
      email: "bot@example.com",
      consent: true,
      honeypot: "https://spam.example",
    });

    expect(result).toEqual({ ok: true, outcome: "ignored" });
    expect(db.rows("newsletter_confirmation_tokens")).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("rate limits by IP — an address cooldown alone would not stop enumeration", async () => {
    const { context, sent } = harness({}, { rateLimited: true });

    const result = await subscribeToNewsletter(context, {
      email: "a@example.com",
      consent: true,
      clientIp: "203.0.113.5",
    });

    expect(result).toEqual({ ok: false, error: "rate_limited" });
    expect(sent).toHaveLength(0);
  });

  it("sends a confirmation email and stores an unused token", async () => {
    const { db, context, sent } = harness();

    const result = await subscribeToNewsletter(context, {
      email: "Ada@Example.com",
      consent: true,
      preferredLanguage: "en",
    });

    expect(result).toEqual({ ok: true, outcome: "confirmation_sent" });

    const [token] = db.rows("newsletter_confirmation_tokens");
    expect(token).toMatchObject({ email: "ada@example.com", used_at: null });

    expect(sent).toHaveLength(1);
    expect(sent[0].templateName).toBe("newsletter-subscription-confirmation");
    expect(sent[0].templateData.confirmationUrl).toBe(
      `https://example.com/newsletter/confirm?token=${token.token}`,
    );
    // No subscriber row until the address is confirmed.
    expect(db.rows("newsletter_subscribers")).toHaveLength(0);
  });

  it("does not re-send within the cooldown, but keeps the token alive", async () => {
    const { db, context, sent } = harness({
      newsletter_confirmation_tokens: [
        {
          id: "t-1",
          email: "ada@example.com",
          token: "existing",
          created_at: "2026-08-04T09:55:00.000Z",
          last_sent_at: "2026-08-04T09:55:00.000Z",
          used_at: null,
        },
      ],
    });

    const result = await subscribeToNewsletter(context, {
      email: "ada@example.com",
      consent: true,
    });

    expect(result).toEqual({ ok: true, outcome: "confirmation_throttled" });
    expect(sent).toHaveLength(0);
    expect(db.rows("newsletter_confirmation_tokens")[0].token).toBe("existing");
  });

  it("issues a fresh token when the previous one was already used", async () => {
    const { db, context } = harness({
      newsletter_confirmation_tokens: [
        {
          id: "t-1",
          email: "ada@example.com",
          token: "burned",
          created_at: "2026-07-01T09:00:00.000Z",
          last_sent_at: "2026-07-01T09:00:00.000Z",
          used_at: "2026-07-01T09:05:00.000Z",
        },
      ],
    });

    await subscribeToNewsletter(context, { email: "ada@example.com", consent: true });

    const [token] = db.rows("newsletter_confirmation_tokens");
    expect(token.token).not.toBe("burned");
    expect(token.used_at).toBeNull();
    expect(token.created_at).toBe("2026-08-04T10:00:00.000Z");
  });

  it("reports success without acting when somebody else's address is already subscribed", async () => {
    const { context, sent } = harness({
      newsletter_subscribers: [
        { id: "s-1", email: "ada@example.com", profile_id: null, subscribed: true },
      ],
    });

    const result = await subscribeToNewsletter(context, {
      email: "ada@example.com",
      consent: true,
    });

    expect(result).toEqual({ ok: true, outcome: "ignored" });
    expect(sent).toHaveLength(0);
  });

  it("skips confirmation for the signed-in owner of the address", async () => {
    const { db, context, sent } = harness(
      {},
      { user: { id: "u-1", email: "ada@example.com" } },
    );

    const result = await subscribeToNewsletter(context, {
      email: "ada@example.com",
      consent: true,
      accessToken: "token",
    });

    expect(result).toEqual({ ok: true, outcome: "activated" });
    expect(db.rows("newsletter_subscribers")[0]).toMatchObject({
      email: "ada@example.com",
      subscribed: true,
    });
    expect(sent.map((entry) => entry.templateName)).toEqual(["newsletter-welcome"]);
  });

  it("activates directly when the confirmation automation is switched off", async () => {
    const { db, context } = harness({
      system_email_automations: [
        { key: "newsletter-confirmation", enabled: false, config: {} },
        { key: "newsletter-welcome", enabled: true, config: {} },
      ],
    });

    const result = await subscribeToNewsletter(context, {
      email: "ada@example.com",
      consent: true,
    });

    expect(result).toEqual({ ok: true, outcome: "activated" });
    expect(db.rows("newsletter_subscribers")).toHaveLength(1);
  });

  it("still subscribes when the confirmation tables have not been migrated yet", async () => {
    const { context } = harness();
    const db = new FakeDb(
      {
        profiles: [],
        newsletter_subscribers: [],
        suppressed_emails: [],
        newsletter_events: [],
        email_notification_preferences: [],
      },
      { missingTables: ["newsletter_confirmation_tokens", "system_email_automations"] },
    );

    const result = await subscribeToNewsletter({ ...context, db }, {
      email: "ada@example.com",
      consent: true,
    });

    expect(result).toEqual({ ok: true, outcome: "activated" });
    expect(db.rows("newsletter_subscribers")).toHaveLength(1);
  });
});

describe("applyUnsubscribe", () => {
  const tokenSeed = {
    email_unsubscribe_tokens: [
      { id: "u-1", email: "ada@example.com", token: "tok", used_at: null },
    ],
    newsletter_subscribers: [
      { id: "s-1", email: "ada@example.com", profile_id: null, subscribed: true },
    ],
    email_notification_preferences: [
      {
        email: "ada@example.com",
        newsletter_enabled: true,
        digest_enabled: true,
        story_notifications_enabled: true,
        like_notifications_frequency: "instant",
        comment_notifications_frequency: "instant",
      },
    ],
  };

  it("one-click turns every publication channel off and suppresses the address", async () => {
    const { db, context } = harness(tokenSeed);

    const result = await applyUnsubscribe(context, { token: "tok", oneClick: true });

    expect(result).toMatchObject({ ok: true, globallySuppressed: false });
    expect(db.rows("newsletter_subscribers")[0].subscribed).toBe(false);
    expect(db.rows("newsletter_events")[0]).toMatchObject({ event_type: "unsubscribed" });
    expect(db.rows("newsletter_unsubscribe_feedback")[0]).toMatchObject({
      source: "mailbox_one_click",
      reason_code: "mailbox_one_click",
    });
    expect(db.rows("email_unsubscribe_tokens")[0].used_at).not.toBeNull();
  });

  it("keeping one channel avoids a global suppression", async () => {
    const { db, context } = harness(tokenSeed);

    await applyUnsubscribe(context, {
      token: "tok",
      preferences: { newsletter_enabled: false, digest_enabled: false },
    });

    expect(db.rows("suppressed_emails")).toHaveLength(0);
    expect(db.rows("newsletter_subscribers")[0].subscribed).toBe(false);
  });

  it("turning everything off suppresses the address globally", async () => {
    const { db, context } = harness(tokenSeed);

    await applyUnsubscribe(context, {
      token: "tok",
      preferences: {
        newsletter_enabled: false,
        digest_enabled: false,
        story_notifications_enabled: false,
        like_notifications_frequency: "none",
        comment_notifications_frequency: "none",
      },
    });

    expect(db.rows("suppressed_emails")[0]).toMatchObject({
      email: "ada@example.com",
      reason: "unsubscribe",
    });
  });

  it("never creates a subscriber row for an address that was not on the list", async () => {
    const { db, context } = harness({
      email_unsubscribe_tokens: tokenSeed.email_unsubscribe_tokens,
      newsletter_subscribers: [],
    });

    await applyUnsubscribe(context, { token: "tok", oneClick: true });

    expect(db.rows("newsletter_subscribers")).toHaveLength(0);
  });

  it("reports an unknown token instead of failing open", async () => {
    const { context } = harness(tokenSeed);

    await expect(applyUnsubscribe(context, { token: "nope" })).resolves.toEqual({
      ok: false,
      error: "not_found",
    });
  });
});
