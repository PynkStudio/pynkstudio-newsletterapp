/**
 * `{{token}}` substitution shared by the dispatcher and the admin preview, so
 * what an editor sees in the composer is what the recipient gets.
 */
import type { NewsletterConfig } from "./config.js";
export type NewsletterMergeVariables = Record<string, string>;
export type NewsletterMergeTag = {
    token: string;
    /** Key shown in the admin composer's tag picker. */
    labelKey: string;
};
/**
 * The tags the dispatcher guarantees a value for. Hosts label them in their own
 * copy — `labelKey` is a translation key, not display text.
 */
export declare const NEWSLETTER_MERGE_TAGS: readonly NewsletterMergeTag[];
/** Unknown tokens render empty rather than leaking `{{...}}` into an inbox. */
export declare function renderMergeTags(template: string, variables: NewsletterMergeVariables): string;
export type MergeVariableInput = {
    userName?: string | null;
    userEmail: string;
    preferredLanguage?: string | null;
    profileId?: string | null;
    siteUrl: string;
    unsubscribeUrl: string;
    messageName: string;
    deliveryType: "campaign" | "automation";
    eventType?: string | null;
    subscriberSource?: string | null;
    /** Used when the recipient has no name at all. Default `friend`. */
    anonymousGreeting?: string;
    now?: Date;
};
export declare function buildMergeVariables(config: NewsletterConfig, params: MergeVariableInput): NewsletterMergeVariables;
export type PreviewVariableInput = {
    messageName: string;
    language: string;
    /** Sample identity shown in the composer preview. */
    sampleName?: string;
    sampleEmail?: string;
    sampleProfileId?: string;
    now?: Date;
};
/**
 * Same shape as a real send, filled with placeholder values, so the composer
 * preview cannot silently diverge from `buildMergeVariables`.
 */
export declare function buildPreviewVariables(config: NewsletterConfig, params: PreviewVariableInput): NewsletterMergeVariables;
//# sourceMappingURL=merge-tags.d.ts.map