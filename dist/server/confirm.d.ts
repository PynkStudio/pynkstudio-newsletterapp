import { type NewsletterContext } from "./context.js";
export type ConfirmationTokenState = {
    valid: boolean;
    alreadyConfirmed: boolean;
    expired: boolean;
    email: string;
    language: string;
};
export type ConfirmResult = {
    ok: true;
    alreadyConfirmed: boolean;
    email: string;
    language: string;
} | {
    ok: false;
    error: "not_found" | "expired" | "failed";
};
/** Read-only check used by the confirmation page before it acts. */
export declare function inspectConfirmationToken(context: NewsletterContext, token: string): Promise<ConfirmationTokenState | null>;
export declare function confirmNewsletterSubscription(context: NewsletterContext, token: string): Promise<ConfirmResult>;
//# sourceMappingURL=confirm.d.ts.map