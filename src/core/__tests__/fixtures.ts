import { resolveNewsletterConfig, type NewsletterConfig } from "../config.js";

export const testConfig = (
  overrides: Partial<Parameters<typeof resolveNewsletterConfig>[0]> = {},
): NewsletterConfig =>
  resolveNewsletterConfig({
    siteUrl: "https://example.com",
    siteName: "Example",
    senderDomain: "mail.example.com",
    ...overrides,
  });
