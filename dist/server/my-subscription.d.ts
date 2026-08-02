/**
 * Self-service subscription state for a signed-in user.
 *
 * Reading returns the current state; writing goes through
 * `activateNewsletterSubscription` when turning on, so the profile switch and
 * the double opt-in flow converge on the same side effects. Turning off is
 * handled here because it must not clear the address's other channels — that
 * distinction is what keeps "stop the newsletter" from meaning "never write to
 * me again".
 */
import { type NewsletterPreferences } from "../core/preferences.js";
import { type NewsletterContext } from "./context.js";
export type MySubscriptionState = {
    email: string;
    subscribed: boolean;
    preferences: NewsletterPreferences;
    /** True when the address is on the suppression list, not just opted out. */
    globallySuppressed: boolean;
};
export type MySubscriptionInput = {
    userId: string;
    userEmail: string;
    /** Omit to read the current state without changing it. */
    subscribed?: boolean;
    source?: unknown;
};
export type MySubscriptionResult = ({
    ok: true;
} & MySubscriptionState) | {
    ok: false;
    error: "failed";
};
export declare function updateMyNewsletterSubscription(context: NewsletterContext, input: MySubscriptionInput): Promise<MySubscriptionResult>;
/**
 * Adds or removes the opt-out suppression. Bounce and complaint rows are left
 * alone: those are provider verdicts, not user preferences.
 */
export declare function applySuppression(context: NewsletterContext, input: {
    email: string;
    suppress: boolean;
    metadata?: Record<string, unknown>;
}): Promise<unknown>;
//# sourceMappingURL=my-subscription.d.ts.map