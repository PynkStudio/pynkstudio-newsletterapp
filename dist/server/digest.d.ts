import { type NewsletterContext } from "./context.js";
export type DigestRange = {
    startDate: Date;
    endDate: Date;
};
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
export declare function runNewsletterDigest<TItem>(context: NewsletterContext, options: RunDigestOptions<TItem>): Promise<DigestResult>;
//# sourceMappingURL=digest.d.ts.map