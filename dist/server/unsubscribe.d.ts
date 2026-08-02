/**
 * Token-based unsubscribe, serving two very different callers.
 *
 * A mailbox provider POSTs `List-Unsubscribe=One-Click` (RFC 8058) with no
 * human involved: that has to turn everything off immediately. A person
 * arriving on the preference centre gets to choose which channels to keep and
 * to leave a reason. Both go through the same token so the audit trail is one
 * table.
 */
import { type NewsletterPreferences } from "../core/preferences.js";
import { type NewsletterContext } from "./context.js";
export type UnsubscribeTokenState = {
    valid: true;
    email: string;
    context: string | null;
    language: string;
    preferences: NewsletterPreferences;
    /** Lets the page offer "also stop following N stories". */
    storySubscriptionCount: number;
    globallySuppressed: boolean;
};
export type UnsubscribeInput = {
    token: string;
    /** True for the provider's automated one-click POST. */
    oneClick?: boolean;
    /** Partial preference patch from the preference centre. Ignored on one-click. */
    preferences?: Partial<NewsletterPreferences> | null;
    reasonCode?: unknown;
    reasonText?: unknown;
    source?: unknown;
    /** Opaque origin marker, e.g. `newsletter:<message id>`. */
    messageContext?: string | null;
};
export type UnsubscribeResult = {
    ok: true;
    email: string;
    preferences: NewsletterPreferences;
    globallySuppressed: boolean;
} | {
    ok: false;
    error: "not_found" | "failed";
};
/** Loads everything the preference centre renders, without changing anything. */
export declare function inspectUnsubscribeToken(context: NewsletterContext, token: string, messageContext?: string | null): Promise<UnsubscribeTokenState | null>;
export declare function applyUnsubscribe(context: NewsletterContext, input: UnsubscribeInput): Promise<UnsubscribeResult>;
/**
 * Returns a live unsubscribe token for an address, minting one if needed.
 *
 * The token is stable while unused so every message to the same person carries
 * the same `List-Unsubscribe` URL; once burned, the next send rotates it.
 */
export declare function ensureUnsubscribeToken(context: NewsletterContext, email: string): Promise<string>;
//# sourceMappingURL=unsubscribe.d.ts.map