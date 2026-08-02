import { describe, expect, it, vi } from "vitest";
import { resolveNewsletterConfig } from "../../core/config.js";
import { dispatchNewsletters } from "../dispatch.js";
import type { NewsletterContext, EnqueueEmailPayload } from "../context.js";
import { FakeDb } from "./fake-db.js";

const config = resolveNewsletterConfig({
  siteUrl: "https://example.com",
  siteName: "Example",
  senderDomain: "mail.example.com",
  // The fake client has no embed support; keep the select flat.
  subscriberProfileEmbed: "profile_id",
});

const campaign = {
  id: "msg-1",
  name: "August issue",
  kind: "campaign",
  status: "scheduled",
  automation_trigger: null,
  automation_delay_minutes: 0,
  scheduled_at: "2026-08-01T00:00:00.000Z",
  from_name: "Editorial",
  subject_translations: { it: "Ciao {{first_name}}", en: "Hi {{first_name}}" },
  preheader_translations: { it: "Novità", en: "News" },
  body_html_translations: {
    it: '<p>Ciao {{first_name}}</p><a href="https://example.com/a">link</a>',
    en: "<p>Hi</p>",
  },
  body_json_translations: null,
};

type Harness = {
  db: FakeDb;
  context: NewsletterContext;
  enqueued: EnqueueEmailPayload[];
};

function harness(overrides: Record<string, unknown[]> = {}): Harness {
  const db = new FakeDb(
    {
      newsletter_messages: [{ ...campaign }],
      newsletter_subscribers: [
        { id: "sub-1", email: "ada@example.com", profile_id: "p-1", preferred_language: "it", source: "homepage", subscribed: true },
        { id: "sub-2", email: "bob@example.com", profile_id: null, preferred_language: "en", source: "homepage", subscribed: true },
      ],
      email_notification_preferences: [
        { email: "ada@example.com", newsletter_enabled: true, digest_enabled: true },
        { email: "bob@example.com", newsletter_enabled: true, digest_enabled: true },
      ],
      suppressed_emails: [],
      newsletter_deliveries: [],
      newsletter_events: [],
      email_unsubscribe_tokens: [],
      system_email_automations: [],
      ...overrides,
    },
    {
      uniqueBy: {
        // Mirrors the partial unique index the migration creates for campaigns.
        newsletter_deliveries: ["newsletter_message_id", "recipient_email"],
      },
    },
  );

  const enqueued: EnqueueEmailPayload[] = [];

  const context: NewsletterContext = {
    config,
    db,
    renderNewsletter: async (input) => ({ html: `<html>${input.bodyHtml}</html>` }),
    sendTemplate: async () => {},
    enqueueEmail: async (payload) => {
      enqueued.push(payload);
      return { error: null };
    },
    now: () => new Date("2026-08-04T07:00:00.000Z"),
    logger: { warn: vi.fn(), error: vi.fn() },
  };

  return { db, context, enqueued };
}

describe("dispatchNewsletters", () => {
  it("queues one delivery per active recipient and marks the campaign sent", async () => {
    const { db, context, enqueued } = harness();

    const summary = await dispatchNewsletters(context, { processEvents: false });

    expect(summary.campaignsQueued).toBe(2);
    expect(enqueued).toHaveLength(2);
    expect(db.rows("newsletter_messages")[0].status).toBe("sent");
  });

  it("renders merge tags and points links at the tracker", async () => {
    const { context, enqueued } = harness();

    await dispatchNewsletters(context, { processEvents: false });

    const toAda = enqueued.find((payload) => payload.to === "ada@example.com")!;
    // No profile row is joined, so `first_name` resolves to empty rather than
    // leaving `{{first_name}}` in the subject line.
    expect(toAda.subject).toBe("Ciao ");
    expect(toAda.from).toBe("Editorial <support@mail.example.com>");
    expect(toAda.html).toContain("https://example.com/api/t/click?delivery=");
    // The text part keeps the original link, not the redirect.
    expect(toAda.text).toContain("https://example.com/unsubscribe?token=");
    expect(toAda.text).not.toContain("/api/t/click");
  });

  it("re-arming a campaign does not send it to the same people twice", async () => {
    const { db, context, enqueued } = harness();

    await dispatchNewsletters(context, { processEvents: false });

    // What "send now" does in the console: put the campaign back in the queue.
    db.rows("newsletter_messages")[0].status = "scheduled";
    const summary = await dispatchNewsletters(context, { processEvents: false });

    expect(summary.campaignsQueued).toBe(0);
    expect(summary.skipped).toBe(2);
    expect(enqueued).toHaveLength(2);
  });

  it("records a suppressed delivery instead of sending to a suppressed address", async () => {
    const { db, context, enqueued } = harness({
      suppressed_emails: [{ email: "bob@example.com", reason: "bounce" }],
    });

    const summary = await dispatchNewsletters(context, { processEvents: false });

    expect(summary.campaignsQueued).toBe(1);
    expect(summary.suppressed).toBe(1);
    expect(enqueued.map((payload) => payload.to)).toEqual(["ada@example.com"]);

    const suppressedRow = db
      .rows("newsletter_deliveries")
      .find((row) => row.recipient_email === "bob@example.com");
    expect(suppressedRow).toMatchObject({
      status: "suppressed",
      metadata: { reason: "suppressed_recipient" },
    });
  });

  it("skips a recipient who turned the newsletter off", async () => {
    const { context, enqueued } = harness({
      email_notification_preferences: [
        { email: "ada@example.com", newsletter_enabled: false, digest_enabled: true },
        { email: "bob@example.com", newsletter_enabled: true, digest_enabled: true },
      ],
    });

    await dispatchNewsletters(context, { processEvents: false });

    expect(enqueued.map((payload) => payload.to)).toEqual(["bob@example.com"]);
  });

  it("fails the delivery instead of sending an empty message", async () => {
    const { db, context, enqueued } = harness({
      newsletter_messages: [
        { ...campaign, subject_translations: {}, body_html_translations: {} },
      ],
    });

    const summary = await dispatchNewsletters(context, { processEvents: false });

    expect(summary.failed).toBe(2);
    expect(enqueued).toHaveLength(0);
    expect(db.rows("newsletter_deliveries")[0]).toMatchObject({
      status: "failed",
      metadata: { reason: "missing_translation" },
    });
  });

  it("reuses one unsubscribe token per address across deliveries", async () => {
    const { db, context } = harness();

    await dispatchNewsletters(context, { processEvents: false });

    const tokens = db.rows("email_unsubscribe_tokens");
    expect(tokens).toHaveLength(2);
    expect(new Set(tokens.map((row) => row.email)).size).toBe(2);
  });

  it("does not call the post-queue hook when nothing was queued", async () => {
    const afterQueue = vi.fn(async () => {});
    const { context } = harness({ newsletter_messages: [] });

    await dispatchNewsletters(context, { processEvents: false, afterQueue });

    expect(afterQueue).not.toHaveBeenCalled();
  });
});
