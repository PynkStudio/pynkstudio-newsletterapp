import { type DispatchOptions } from "../server/dispatch.js";
import { type RunDigestOptions } from "../server/digest.js";
import { type NewsletterContextSource } from "../server/context.js";
export type FetchHandler = (request: Request) => Promise<Response>;
export declare function createSubscribeHandler(source: NewsletterContextSource): FetchHandler;
export declare function createConfirmHandler(source: NewsletterContextSource): FetchHandler;
export declare function createMySubscriptionHandler(source: NewsletterContextSource): FetchHandler;
export declare function createUnsubscribeHandler(source: NewsletterContextSource): FetchHandler;
export type SuppressionHandlerOptions = {
    /**
     * Authorizes the webhook caller. Required — an unauthenticated caller could
     * suppress arbitrary addresses.
     */
    authorize: (request: Request) => Promise<boolean> | boolean;
};
export declare function createSuppressionHandler(source: NewsletterContextSource, options: SuppressionHandlerOptions): FetchHandler;
export type DispatchHandlerOptions = Omit<DispatchOptions, "messageId" | "processEvents">;
export declare function createDispatchHandler(source: NewsletterContextSource, options?: DispatchHandlerOptions): FetchHandler;
export type DigestHandlerOptions<TItem> = Omit<RunDigestOptions<TItem>, "startDate" | "endDate" | "days" | "recipientEmail" | "issueLabel">;
export declare function createDigestHandler<TItem>(source: NewsletterContextSource, options: DigestHandlerOptions<TItem>): FetchHandler;
/** Always answers with the pixel: a tracking error must not break the image. */
export declare function createOpenTrackingHandler(source: NewsletterContextSource): FetchHandler;
export declare function createClickTrackingHandler(source: NewsletterContextSource): FetchHandler;
//# sourceMappingURL=handlers.d.ts.map