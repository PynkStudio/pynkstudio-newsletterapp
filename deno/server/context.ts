/**
 * The contract between the package and its host.
 *
 * Everything environment-specific — the database client, the email renderer,
 * the transactional sender, auth — is injected here, which is why the package
 * depends on neither `@supabase/supabase-js` nor any email library, and runs
 * unchanged on Deno edge functions and Node serverless.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import type { NewsletterConfig } from "../core/config.ts";
import type { SystemAutomationDefaults } from "../core/automations.ts";
import type { PreferenceDefaults } from "../core/preferences.ts";

/**
 * Minimal structural type for the Supabase client.
 *
 * Deliberately loose: PostgREST splits its fluent API across several builder
 * classes, so a strict structural type would reject a real `SupabaseClient`
 * instead of accepting it. Same convention as `@pynkstudio/mailapp`.
 */
export type NewsletterDb = {
  from: (table: string) => any;
  rpc: (name: string, params?: Record<string, unknown>) => any;
};

export type NewsletterLogger = {
  info?: (message: string, meta?: unknown) => void;
  warn: (message: string, meta?: unknown) => void;
  error: (message: string, meta?: unknown) => void;
};

/** What the host renderer receives for one recipient of one campaign. */
export type RenderNewsletterInput = {
  /** Language the body was actually resolved in, not the requested one. */
  language: string;
  subject: string;
  preheader: string;
  /** Body with merge tags applied and links already rewritten for tracking. */
  bodyHtml: string;
  unsubscribeUrl: string;
  trackingPixelUrl: string;
  messageName: string;
  recipientEmail: string;
};

export type RenderedNewsletter = {
  html: string;
  /** Plain-text part. Derived from the body with `stripHtml` when omitted. */
  text?: string;
};

/** A transactional template send: confirmation, welcome, digest. */
export type SendTemplateInput = {
  templateName: string;
  recipientEmail: string;
  idempotencyKey: string;
  templateData: Record<string, unknown>;
};

export type EnqueueEmailPayload = {
  run_id: string;
  to: string;
  from: string;
  sender_domain: string;
  subject: string;
  html: string;
  text: string;
  purpose: string;
  label: string;
  idempotency_key: string;
  /** Drives `List-Unsubscribe` / `List-Unsubscribe-Post` on the queued message. */
  unsubscribe_token: string;
  message_id: string;
  metadata: Record<string, unknown>;
  queued_at: string;
};

export type NewsletterAuthUser = {
  id: string;
  email?: string | null;
};

export type NewsletterContext = {
  config: NewsletterConfig;
  /** Service-role client. Every write in this package assumes it bypasses RLS. */
  db: NewsletterDb;

  /**
   * Tenant this context is bound to, on a multi-tenant host.
   *
   * When set, every query the server modules run is filtered to it and every
   * row they write is stamped with it — see `scope.ts`. Leave unset for a
   * single-tenant host and the scoping disappears entirely.
   *
   * Build one context per tenant: a context is a binding, not a switch.
   */
  tenantId?: string | null;

  /**
   * Wraps a campaign body in the host's own email shell. This is where brand
   * fonts, colours and footer copy live — the package never emits markup.
   *
   * Optional so a tracking-only host (the routes that must sit on the brand
   * domain) can build a context with just `config` and `db`. Dispatching
   * without it throws.
   */
  renderNewsletter?: (input: RenderNewsletterInput) => Promise<RenderedNewsletter>;

  /**
   * Sends one of the host's transactional templates. The package only names
   * templates (`newsletter-subscription-confirmation`, `newsletter-welcome`,
   * `newsletter-digest`) and passes data; the host owns the markup and the
   * subject line.
   *
   * Optional for the same reason as `renderNewsletter`.
   */
  sendTemplate?: (input: SendTemplateInput) => Promise<void>;

  /**
   * Pushes a rendered newsletter onto the host's send queue. Defaults to
   * `rpc(config.rpc.enqueueEmail, { queue_name, payload })`.
   */
  enqueueEmail?: (payload: EnqueueEmailPayload) => Promise<{ error: unknown }>;

  /** Resolves a bearer token to a user. Required by the authenticated flows. */
  getUserFromToken?: (token: string) => Promise<NewsletterAuthUser | null>;

  /**
   * True for a token that is the platform's own service key. Lets internal
   * schedulers call dispatch without going through a user lookup.
   */
  isServiceToken?: (token: string) => boolean;

  /** Shared secret accepted on `x-cron-secret`, compared in constant time. */
  cronSecret?: () => string | undefined;

  /** Extra boolean channels the host stores on the preferences row. */
  preferenceDefaults?: PreferenceDefaults;
  /** Extra preference columns to select alongside the built-in ones. */
  preferenceColumns?: readonly string[];
  /** Extra automation keys the host registers on the same table. */
  automationDefaults?: SystemAutomationDefaults;

  logger?: NewsletterLogger;
  /** Injectable clock, so schedule-sensitive behaviour is testable. */
  now?: () => Date;
  /** Injectable id source. Defaults to `crypto.randomUUID()`. */
  randomUUID?: () => string;
};

/**
 * A context, or a factory for one.
 *
 * Handler factories accept the lazy form so a route module can be imported
 * without constructing a database client — a serverless cold start should not
 * fail at import time because an env var is missing.
 */
export type NewsletterContextSource = NewsletterContext | (() => NewsletterContext);

export const resolveContext = (source: NewsletterContextSource): NewsletterContext =>
  typeof source === "function" ? source() : source;

export function requireRenderer(
  context: NewsletterContext,
): NonNullable<NewsletterContext["renderNewsletter"]> {
  if (!context.renderNewsletter) {
    throw new Error("newsletterapp: renderNewsletter is required to dispatch a campaign");
  }
  return context.renderNewsletter;
}

export function requireTemplateSender(
  context: NewsletterContext,
): NonNullable<NewsletterContext["sendTemplate"]> {
  if (!context.sendTemplate) {
    throw new Error("newsletterapp: sendTemplate is required to send transactional newsletter mail");
  }
  return context.sendTemplate;
}

export const contextNow = (context: NewsletterContext): Date =>
  context.now ? context.now() : new Date();

export const contextUUID = (context: NewsletterContext): string =>
  context.randomUUID ? context.randomUUID() : crypto.randomUUID();

/** Opaque token: a UUID with the dashes removed. */
export const contextToken = (context: NewsletterContext): string =>
  contextUUID(context).replaceAll("-", "");

export const contextLogger = (context: NewsletterContext): NewsletterLogger =>
  context.logger ?? {
    info: (message, meta) => console.log(message, meta ?? ""),
    warn: (message, meta) => console.warn(message, meta ?? ""),
    error: (message, meta) => console.error(message, meta ?? ""),
  };

export async function enqueueEmail(
  context: NewsletterContext,
  payload: EnqueueEmailPayload,
): Promise<{ error: unknown }> {
  if (context.enqueueEmail) {
    return context.enqueueEmail(payload);
  }

  const { error } = await context.db.rpc(context.config.rpc.enqueueEmail, {
    queue_name: context.config.queueName,
    payload,
  });

  return { error };
}

/**
 * Constant-time string comparison for the cron secret. A short-circuiting
 * compare on a shared secret leaks its prefix through timing.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) {
    mismatch |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }

  return mismatch === 0;
}
