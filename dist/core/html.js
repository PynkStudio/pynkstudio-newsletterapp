/** HTML → text and link rewriting for newsletter bodies. */
/**
 * Plain-text alternative for a rendered body. Not a general-purpose HTML
 * parser: it exists so the queued message has a `text/plain` part, which is
 * what stops bulk filters from flagging an HTML-only newsletter.
 */
export function stripHtml(html) {
    return html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<\/(h1|h2|h3|li|blockquote)>/gi, "\n")
        .replace(/<li>/gi, "- ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
}
/**
 * Points every absolute href at the click tracker.
 *
 * Because this rewrites *every* link, the tracking base must live on the
 * sending brand's own domain: hosting it elsewhere makes 100% of a
 * newsletter's links mismatch the From domain, which is exactly the signal
 * mailbox providers penalise.
 */
export function rewriteTrackedLinks(html, trackingBaseUrl) {
    return html.replace(/href=(["'])(https?:\/\/[^"']+)\1/gi, (_, quote, href) => `href=${quote}${trackingBaseUrl}&url=${encodeURIComponent(href)}${quote}`);
}
//# sourceMappingURL=html.js.map