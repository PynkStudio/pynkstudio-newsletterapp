import { type DispatchOptions } from "../server/dispatch.js";
import { type RunDigestOptions } from "../server/digest.js";
import type { NewsletterContext } from "../server/context.js";
export type FetchHandler = (request: Request) => Promise<Response>;
export declare function createSubscribeHandler(context: NewsletterContext): FetchHandler;
export declare function createConfirmHandler(context: NewsletterContext): FetchHandler;
export declare function createMySubscriptionHandler(context: NewsletterContext): FetchHandler;
export declare function createUnsubscribeHandler(context: NewsletterContext): FetchHandler;
export type SuppressionHandlerOptions = {
    /**
     * Authorizes the webhook caller. Required — an unauthenticated caller could
     * suppress arbitrary addresses.
     */
    authorize: (request: Request) => Promise<boolean> | boolean;
};
export declare function createSuppressionHandler(context: NewsletterContext, options: SuppressionHandlerOptions): FetchHandler;
export type DispatchHandlerOptions = Omit<DispatchOptions, "messageId" | "processEvents">;
export declare function createDispatchHandler(context: NewsletterContext, options?: DispatchHandlerOptions): FetchHandler;
export type DigestHandlerOptions<TItem> = Omit<RunDigestOptions<TItem>, "startDate" | "endDate" | "days" | "recipientEmail" | "issueLabel">;
export declare function createDigestHandler<TItem>(context: NewsletterContext, options: DigestHandlerOptions<TItem>): FetchHandler;
/** Always answers with the pixel: a tracking error must not break the image. */
export declare function createOpenTrackingHandler(context: NewsletterContext): FetchHandler;
export declare function createClickTrackingHandler(context: NewsletterContext): FetchHandler;
//# sourceMappingURL=handlers.d.ts.map