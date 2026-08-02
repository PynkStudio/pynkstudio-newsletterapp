/**
 * Periodic digest.
 *
 * The package owns the parts that are the same everywhere — the time window,
 * who is eligible, per-recipient language, the idempotency key, the counts —
 * and delegates the two parts that are not: which content goes in the digest,
 * and what the template payload looks like. Those depend on the host's content
 * model and are passed in.
 */
import { normalizeLanguage } from "../core/language.ts";
import { normalizeEmail } from "../core/email-address.ts";
import { selectFrom } from "./scope.ts";

import {
  contextLogger,
  contextNow,
  requireTemplateSender,
  type NewsletterContext,
} from "./context.ts";
import {
  firstEmbedded,
  type NewsletterProfileRow,
  type NewsletterSubscriberRow,
} from "./rows.ts";

export type DigestRange = { startDate: Date; endDate: Date };

export type DigestRecipient = {
  email: string;
  language: string;
  name: string | null;
  profileId: string | null;
};

export type DigestTemplateInput<TItem> = {
  recipient: DigestRecipient;
  /** e.g. `Weekly digest · 1 Mar 2026 - 7 Mar 2026`. */
  issueLabel: string;
  periodLabel: string;
  items: readonly TItem[];
  range: DigestRange;
};

export type RunDigestOptions<TItem> = {
  /** ISO timestamp. Defaults to `days` before `endDate`. */
  startDate?: string | null;
  /** ISO timestamp. Defaults to now. */
  endDate?: string | null;
  /** Window length when `startDate` is absent. Clamped to 1…30. Default 7. */
  days?: number | null;
  /** Restrict the run to one address — used for admin test sends. */
  recipientEmail?: string | null;
  /** Overrides the generated issue label. */
  issueLabel?: string | null;
  /** Template name to send. Default `newsletter-digest`. */
  templateName?: string;

  /** Loads the content for the window. An empty result short-circuits the run. */
  loadItems: (range: DigestRange) => Promise<readonly TItem[]>;
  /** Builds the per-recipient template payload. */
  buildTemplateData: (input: DigestTemplateInput<TItem>) => Record<string, unknown>;
  /** Formats the label for a window. Default: localized `d MMM y` range. */
  formatPeriodLabel?: (range: DigestRange, language: string) => string;
  /** Builds the issue label from the period. Default: `Digest · <period>`. */
  formatIssueLabel?: (periodLabel: string, language: string) => string;
};

export type DigestResult = {
  queued: number;
  failed: number;
  /** Recipients dropped because they opted out of the digest specifically. */
  skipped: number;
  reason?: "no_items" | "no_recipients" | "all_recipients_opted_out";
};

export async function runNewsletterDigest<TItem>(
  context: NewsletterContext,
  options: RunDigestOptions<TItem>,
): Promise<DigestResult> {
  const { config } = context;
  const log = contextLogger(context);

  const range = resolveRange(context, options);
  const items = await options.loadItems(range);

  if (!items.length) {
    return { queued: 0, failed: 0, skipped: 0, reason: "no_items" };
  }

  const recipientFilter = options.recipientEmail ? normalizeEmail(options.recipientEmail) : null;

  let recipientsQuery = selectFrom(
    context,
    "subscribers",
    `id, email, profile_id, preferred_language, subscribed, ${config.subscriberProfileEmbed}`,
  ).eq("subscribed", true);

  if (recipientFilter) {
    recipientsQuery = recipientsQuery.eq("email", recipientFilter);
  }

  const { data: recipients, error: recipientsError } = await recipientsQuery;
  if (recipientsError) throw recipientsError;

  const allRecipients = (recipients ?? []) as NewsletterSubscriberRow[];
  if (!allRecipients.length) {
    return { queued: 0, failed: 0, skipped: 0, reason: "no_recipients" };
  }

  // `digest_enabled` is a separate switch from `newsletter_enabled`: somebody
  // can want campaigns without the recurring roundup.
  const { data: preferenceRows, error: preferenceError } = await selectFrom(
    context,
    "preferences",
    "email, digest_enabled",
  )
    .in(
      "email",
      allRecipients.map((recipient) => normalizeEmail(recipient.email)),
    );

  if (preferenceError) throw preferenceError;

  const digestEnabled = new Map<string, boolean>(
    (preferenceRows ?? []).map((row: { email: string; digest_enabled: boolean }) => [
      normalizeEmail(row.email),
      row.digest_enabled,
    ]),
  );

  const eligible = allRecipients.filter(
    (recipient) => digestEnabled.get(normalizeEmail(recipient.email)) ?? true,
  );

  if (!eligible.length) {
    return {
      queued: 0,
      failed: 0,
      skipped: allRecipients.length,
      reason: "all_recipients_opted_out",
    };
  }

  const formatPeriod = options.formatPeriodLabel ?? defaultPeriodLabel;
  const formatIssue = options.formatIssueLabel ?? defaultIssueLabel;
  const templateName = options.templateName ?? "newsletter-digest";

  const results = await Promise.allSettled(
    eligible.map(async (row) => {
      const profile = firstEmbedded<NewsletterProfileRow>(row.profiles);
      const language = normalizeLanguage(
        config,
        profile?.preferred_language ?? row.preferred_language,
      );
      const recipient: DigestRecipient = {
        email: normalizeEmail(row.email),
        language,
        name: profile?.name ?? null,
        profileId: row.profile_id,
      };

      const periodLabel = formatPeriod(range, language);
      const issueLabel = options.issueLabel?.trim() || formatIssue(periodLabel, language);

      await requireTemplateSender(context)({
        templateName,
        recipientEmail: recipient.email,
        // Stable per issue and recipient: a re-run of the same window is
        // deduplicated by the provider instead of arriving twice.
        idempotencyKey: `${templateName}:${issueLabel}:${recipient.email}`,
        templateData: options.buildTemplateData({
          recipient,
          issueLabel,
          periodLabel,
          items,
          range,
        }),
      });
    }),
  );

  const queued = results.filter((result) => result.status === "fulfilled").length;
  const failed = results.length - queued;

  if (failed > 0) {
    log.error(
      "Some newsletter digest deliveries failed",
      results
        .filter((result): result is PromiseRejectedResult => result.status === "rejected")
        .map((result) => result.reason),
    );
  }

  return { queued, failed, skipped: allRecipients.length - eligible.length };
}

/**
 * Whole-day boundaries in UTC: a digest is a "these days" artefact, and a
 * window that starts mid-morning silently drops that morning's content.
 */
function resolveRange<TItem>(
  context: NewsletterContext,
  options: RunDigestOptions<TItem>,
): DigestRange {
  const endDate = new Date(options.endDate?.trim() || contextNow(context).toISOString());
  if (Number.isNaN(endDate.getTime())) {
    throw new Error("Invalid digest endDate");
  }

  const days =
    typeof options.days === "number" && Number.isFinite(options.days) && options.days > 0
      ? Math.min(Math.round(options.days), 30)
      : 7;

  const startDate = new Date(options.startDate?.trim() || endDate.toISOString());
  if (Number.isNaN(startDate.getTime())) {
    throw new Error("Invalid digest startDate");
  }

  if (!options.startDate?.trim()) {
    startDate.setUTCDate(endDate.getUTCDate() - (days - 1));
  }

  startDate.setUTCHours(0, 0, 0, 0);
  endDate.setUTCHours(23, 59, 59, 999);

  return { startDate, endDate };
}

function defaultPeriodLabel(range: DigestRange, language: string): string {
  const formatter = new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const start = formatter.format(range.startDate);
  const end = formatter.format(range.endDate);

  return start === end ? start : `${start} - ${end}`;
}

function defaultIssueLabel(periodLabel: string): string {
  return `Digest · ${periodLabel}`;
}
