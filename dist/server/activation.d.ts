import { type NewsletterContext } from "./context.js";
export type ActivateSubscriptionInput = {
    email: string;
    profileId?: string | null;
    preferredLanguage?: string | null;
    recipientName?: string | null;
    source?: string | null;
    /** Burn this specific confirmation token. */
    confirmationTokenId?: string | null;
    /**
     * Burn every pending confirmation token for the address instead. Used when
     * the address was verified another way (an authenticated user opting in), so
     * an old confirmation link cannot be replayed afterwards.
     */
    markAllConfirmationTokensUsed?: boolean;
};
export type ActivateSubscriptionResult = {
    email: string;
    language: string;
    /** True when the address was already subscribed — no event, no welcome. */
    alreadySubscribed: boolean;
};
export declare function activateNewsletterSubscription(context: NewsletterContext, input: ActivateSubscriptionInput): Promise<ActivateSubscriptionResult>;
//# sourceMappingURL=activation.d.ts.map