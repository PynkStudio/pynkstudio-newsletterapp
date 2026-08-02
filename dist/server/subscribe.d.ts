import { type NewsletterContext } from "./context.js";
export type SubscribeInput = {
    email: unknown;
    /** Must be exactly `true`. Consent is never inferred. */
    consent: unknown;
    /** Hidden field(s); any value at all means a bot filled the form. */
    honeypot?: unknown;
    preferredLanguage?: unknown;
    source?: unknown;
    /** Caller-resolved client IP, used for the rate-limit bucket. */
    clientIp?: string | null;
    /** Bearer token of the visitor, when the form was submitted while signed in. */
    accessToken?: string | null;
};
export type SubscribeOutcome = 
/** Address was verified (signed-in owner, or confirmation disabled): live now. */
"activated"
/** Double opt-in email queued. */
 | "confirmation_sent"
/** Within the resend cooldown — token refreshed, no second email. */
 | "confirmation_throttled"
/** Honeypot tripped, or already subscribed. Reported as success on purpose. */
 | "ignored";
export type SubscribeResult = {
    ok: true;
    outcome: SubscribeOutcome;
} | {
    ok: false;
    error: "invalid_email" | "consent_required" | "rate_limited" | "failed";
};
export declare function subscribeToNewsletter(context: NewsletterContext, input: SubscribeInput): Promise<SubscribeResult>;
//# sourceMappingURL=subscribe.d.ts.map