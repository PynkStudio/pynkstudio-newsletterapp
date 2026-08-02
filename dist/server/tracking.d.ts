import { type NewsletterContext } from "./context.js";
/** Never throws: a tracking failure must not break the image in the email. */
export declare function registerNewsletterOpen(context: NewsletterContext, input: {
    deliveryId?: string | null;
    token?: string | null;
}): Promise<boolean>;
export type ClickResolution = {
    /** Where to send the browser. Never null — falls back to the site root. */
    location: string;
    /** True when the click matched a real delivery and was recorded. */
    registered: boolean;
};
/**
 * Resolves a tracked click, failing closed.
 *
 * If the delivery/token pair does not match a real delivery the visitor goes to
 * the site root, not to the requested URL. Redirecting anyway would make this
 * an open redirect on the sending brand's own domain: usable for phishing and
 * damaging to the domain's reputation.
 */
export declare function resolveNewsletterClick(context: NewsletterContext, input: {
    deliveryId?: string | null;
    token?: string | null;
    url?: string | null;
}): Promise<ClickResolution>;
//# sourceMappingURL=tracking.d.ts.map