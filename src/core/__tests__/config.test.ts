import { describe, expect, it } from "vitest";
import { resolveNewsletterConfig } from "../config.js";
import { testConfig } from "./fixtures.js";

describe("resolveNewsletterConfig", () => {
  it("strips a trailing slash from the site URL so built URLs never double up", () => {
    const config = resolveNewsletterConfig({
      siteUrl: "https://example.com/",
      siteName: "Example",
      senderDomain: "mail.example.com",
    });

    expect(config.siteUrl).toBe("https://example.com");
    expect(config.confirmUrl("abc")).toBe("https://example.com/newsletter/confirm?token=abc");
  });

  it("builds the sender address from the brand, overridable per message", () => {
    const config = testConfig();

    expect(config.fromAddress()).toBe("Example <support@mail.example.com>");
    expect(config.fromAddress("Editorial")).toBe("Editorial <support@mail.example.com>");
    expect(config.fromAddress("   ")).toBe("Example <support@mail.example.com>");
  });

  it("keeps tracking URLs on the brand domain", () => {
    const { open, clickBase } = testConfig().trackingUrls("d-1", "t-1");

    expect(open).toBe("https://example.com/api/t/open?delivery=d-1&token=t-1");
    expect(clickBase).toBe("https://example.com/api/t/click?delivery=d-1&token=t-1");
  });

  it("encodes the unsubscribe context so a message id cannot break the query", () => {
    const url = testConfig().unsubscribeUrl("tok", "newsletter:a&b=c");

    expect(url).toBe(
      "https://example.com/unsubscribe?token=tok&context=newsletter%3Aa%26b%3Dc",
    );
  });

  it("localizes public URLs, falling back to the default site language", () => {
    const config = testConfig();

    expect(config.localizedUrl("it", "/logbook")).toBe("https://example.com/it/logbook");
    expect(config.localizedUrl("fr", "/logbook")).toBe("https://example.com/en/logbook");
    expect(config.localizedUrl("it", "/")).toBe("https://example.com/it");
  });

  it("lets a host override table and rpc names without losing the defaults", () => {
    const config = testConfig({
      tables: { subscribers: "subs" },
      rpc: { hasRole: "is_admin" },
    });

    expect(config.tables.subscribers).toBe("subs");
    expect(config.tables.deliveries).toBe("newsletter_deliveries");
    expect(config.rpc.hasRole).toBe("is_admin");
    expect(config.rpc.registerOpen).toBe("newsletter_register_open");
  });
});
