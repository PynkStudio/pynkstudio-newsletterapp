/** HTML → text and link rewriting for newsletter bodies. */
/**
 * Plain-text alternative for a rendered body. Not a general-purpose HTML
 * parser: it exists so the queued message has a `text/plain` part, which is
 * what stops bulk filters from flagging an HTML-only newsletter.
 */
export declare function stripHtml(html: string): string;
/**
 * Points every absolute href at the click tracker.
 *
 * Because this rewrites *every* link, the tracking base must live on the
 * sending brand's own domain: hosting it elsewhere makes 100% of a
 * newsletter's links mismatch the From domain, which is exactly the signal
 * mailbox providers penalise.
 */
export declare function rewriteTrackedLinks(html: string, trackingBaseUrl: string): string;
//# sourceMappingURL=html.d.ts.map