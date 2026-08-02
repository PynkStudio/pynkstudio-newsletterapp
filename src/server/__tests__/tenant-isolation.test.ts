/**
 * Cross-tenant isolation.
 *
 * These are behavioural tests, not assertions about call shapes: two tenants'
 * rows live in the same fake tables, and every check asks "did tenant A's
 * operation touch tenant B's data?". A regression in `scope.ts` — one helper
 * that forgets the filter, one write that forgets the stamp — fails here rather
 * than in production, where the symptom is one customer's campaign landing in
 * another customer's inbox.
 */
import { describe, expect, it, vi } from "vitest";
import { resolveNewsletterConfig } from "../../core/config.js";
import { dispatchNewsletters } from "../dispatch.js";
import { subscribeToNewsletter } from "../subscribe.js";
import { applyUnsubscribe, ensureUnsubscribeToken } from "../unsubscribe.js";
import { applySuppressionEvent } from "../suppression.js";
import type { EnqueueEmailPayload, NewsletterContext } from "../context.js";
import { FakeDb } from "./fake-db.js";

const TENANT_A = "valentina-orciuoli";
const TENANT_B = "bepork";

const config = resolveNewsletterConfig({
  siteUrl: "https://example.com",
  siteName: "Example",
  senderDomain: "mail.example.com",
  subscriberProfileEmbed: "profile_id",
  // A scoped table's natural key gains the tenant column.
  conflictTargets: {
    preferences: "tenant_id,email",
    suppressedEmails: "tenant_id,email",
    systemAutomations: "tenant_id,key",
  },
});

const campaign = (tenantId: string, id: string) => ({
  id,
  tenant_id: tenantId,
  name: `campaign-${tenantId}`,
  kind: "campaign",
  status: "scheduled",
  automation_trigger: null,
  automation_delay_minutes: 0,
  scheduled_at: "2026-08-01T00:00:00.000Z",
  from_name: null,
  subject_translations: { it: "Ciao" },
  preheader_translations: {},
  body_html_translations: { it: "<p>Ciao</p>" },
  body_json_translations: null,
});

const subscriber = (tenantId: string, id: string, email: string) => ({
  id,
  tenant_id: tenantId,
  email,
  profile_id: null,
  preferred_language: "it",
  source: "web",
  subscribed: true,
});

function harness(tenantId: string | null) {
  const enqueued: EnqueueEmailPayload[] = [];
  const db = new FakeDb(
    {
      newsletter_messages: [campaign(TENANT_A, "msg-a"), campaign(TENANT_B, "msg-b")],
      newsletter_subscribers: [
        subscriber(TENANT_A, "sub-a", "lettrice@example.com"),
        subscriber(TENANT_B, "sub-b", "cliente@example.com"),
      ],
      email_notification_preferences: [
        { tenant_id: TENANT_A, email: "lettrice@example.com", newsletter_enabled: true, digest_enabled: true },
        { tenant_id: TENANT_B, email: "cliente@example.com", newsletter_enabled: true, digest_enabled: true },
      ],
      suppressed_emails: [],
      newsletter_deliveries: [],
      newsletter_events: [],
      email_unsubscribe_tokens: [
        { id: "tok-b", tenant_id: TENANT_B, email: "cliente@example.com", token: "token-di-b", used_at: null },
      ],
      newsletter_confirmation_tokens: [],
      newsletter_unsubscribe_feedback: [],
      system_email_automations: [],
      profiles: [],
      story_subscriptions: [],
      email_send_log: [],
    },
    {
      uniqueBy: {
        newsletter_deliveries: ["tenant_id", "newsletter_message_id", "recipient_email"],
        email_notification_preferences: ["tenant_id", "email"],
        suppressed_emails: ["tenant_id", "email"],
      },
      rpc: { consume_rate_limit: () => ({ data: true, error: null }) },
    },
  );

  const context: NewsletterContext = {
    config,
    db,
    tenantId,
    renderNewsletter: async () => ({ html: "<html></html>" }),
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

describe("dispatch under a tenant", () => {
  it("sends only that tenant's campaign, only to that tenant's list", async () => {
    const { db, context, enqueued } = harness(TENANT_A);

    const summary = await dispatchNewsletters(context, { processEvents: false });

    expect(summary.campaignsQueued).toBe(1);
    expect(enqueued.map((p) => p.to)).toEqual(["lettrice@example.com"]);

    // The other tenant's campaign was not picked up, and its message row is untouched.
    expect(db.rows("newsletter_messages").find((r) => r.id === "msg-b")?.status).toBe("scheduled");
    expect(db.rows("newsletter_deliveries").every((r) => r.tenant_id === TENANT_A)).toBe(true);
  });

  it("stamps the tenant on every row it writes", async () => {
    const { db, context } = harness(TENANT_A);

    await dispatchNewsletters(context, { processEvents: false });

    const delivery = db.rows("newsletter_deliveries")[0];
    expect(delivery.tenant_id).toBe(TENANT_A);

    const token = db.rows("email_unsubscribe_tokens").find((r) => r.email === "lettrice@example.com");
    expect(token?.tenant_id).toBe(TENANT_A);
  });

  it("does not treat another tenant's suppression as its own", async () => {
    const { db, context, enqueued } = harness(TENANT_A);
    // Same address suppressed, but for the other tenant.
    db.rows("suppressed_emails").push({
      tenant_id: TENANT_B,
      email: "lettrice@example.com",
      reason: "bounce",
    });

    await dispatchNewsletters(context, { processEvents: false });

    expect(enqueued.map((p) => p.to)).toEqual(["lettrice@example.com"]);
  });

  it("honours a suppression that belongs to it", async () => {
    const { db, context, enqueued } = harness(TENANT_A);
    db.rows("suppressed_emails").push({
      tenant_id: TENANT_A,
      email: "lettrice@example.com",
      reason: "bounce",
    });

    const summary = await dispatchNewsletters(context, { processEvents: false });

    expect(summary.suppressed).toBe(1);
    expect(enqueued).toHaveLength(0);
  });
});

describe("tokens are tenant-local", () => {
  it("refuses an unsubscribe token issued for another tenant", async () => {
    const { context } = harness(TENANT_A);

    await expect(applyUnsubscribe(context, { token: "token-di-b", oneClick: true })).resolves.toEqual(
      { ok: false, error: "not_found" },
    );
  });

  it("accepts it under its own tenant", async () => {
    const { context } = harness(TENANT_B);

    const result = await applyUnsubscribe(context, { token: "token-di-b", oneClick: true });

    expect(result.ok).toBe(true);
  });

  it("mints separate tokens for the same address on two tenants", async () => {
    const a = harness(TENANT_A);
    const b = harness(TENANT_B);
    // Same person, same address, two unrelated lists.
    const tokenA = await ensureUnsubscribeToken(a.context, "stessa@example.com");
    const tokenB = await ensureUnsubscribeToken(b.context, "stessa@example.com");

    expect(tokenA).not.toBe(tokenB);
    expect(a.db.rows("email_unsubscribe_tokens").at(-1)?.tenant_id).toBe(TENANT_A);
    expect(b.db.rows("email_unsubscribe_tokens").at(-1)?.tenant_id).toBe(TENANT_B);
  });
});

describe("subscribe and suppression under a tenant", () => {
  it("adds the subscriber to the calling tenant only", async () => {
    const { db, context } = harness(TENANT_A);

    const result = await subscribeToNewsletter(context, {
      email: "nuova@example.com",
      consent: true,
    });

    expect(result).toEqual({ ok: true, outcome: "confirmation_sent" });
    const token = db.rows("newsletter_confirmation_tokens")[0];
    expect(token.tenant_id).toBe(TENANT_A);
    expect(db.rows("newsletter_subscribers").filter((r) => r.tenant_id === TENANT_B)).toHaveLength(1);
  });

  it("an address already subscribed elsewhere can still subscribe here", async () => {
    const { context } = harness(TENANT_A);

    // Subscribed on tenant B; from tenant A's perspective this is a new address,
    // so it must get a confirmation rather than the silent "already subscribed".
    const result = await subscribeToNewsletter(context, {
      email: "cliente@example.com",
      consent: true,
    });

    expect(result).toEqual({ ok: true, outcome: "confirmation_sent" });
  });

  it("a provider suppression lands on the tenant that sent the message", async () => {
    const { db, context } = harness(TENANT_A);

    await applySuppressionEvent(context, { email: "lettrice@example.com", reason: "bounce" });

    const suppressed = db.rows("suppressed_emails");
    expect(suppressed).toHaveLength(1);
    expect(suppressed[0].tenant_id).toBe(TENANT_A);
    // The other tenant's subscriber is still active.
    expect(db.rows("newsletter_subscribers").find((r) => r.id === "sub-b")?.subscribed).toBe(true);
  });
});

describe("without a tenant", () => {
  it("behaves as a single global list", async () => {
    const { context, enqueued } = harness(null);

    const summary = await dispatchNewsletters(context, { processEvents: false });

    // No scoping: both campaigns are due and both subscribers are on the list.
    expect(summary.campaignsQueued).toBe(4);
    expect(enqueued).toHaveLength(4);
  });
});
