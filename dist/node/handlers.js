/**
 * Node/Vercel `(req, res)` routes.
 *
 * These exist because the endpoints that appear *inside* a newsletter — the
 * open pixel, the click redirect, the `List-Unsubscribe` target — must live on
 * the sending brand's own domain. Hosting them on a provider subdomain makes
 * every link in the message mismatch the From domain, which is one of the
 * strongest spam signals a bulk sender can carry.
 */
import { TRACKING_PIXEL_GIF, TRACKING_PIXEL_HEADERS, TRACKING_REDIRECT_HEADERS, } from "../core/tracking.js";
import { registerNewsletterOpen, resolveNewsletterClick } from "../server/tracking.js";
import { applyUnsubscribe } from "../server/unsubscribe.js";
import { resolveContext, } from "../server/context.js";
import { firstQueryParam, readTextBody, redirect, sendJson, } from "./http.js";
/** Open pixel. Answers with the GIF whatever happens. */
export function createNodeOpenHandler(source) {
    const sendPixel = (res) => {
        res.statusCode = 200;
        for (const [name, value] of Object.entries(TRACKING_PIXEL_HEADERS)) {
            res.setHeader(name, value);
        }
        res.end(TRACKING_PIXEL_GIF);
    };
    return async (req, res) => {
        const context = resolveContext(source);
        if (req.method !== "GET" && req.method !== "HEAD") {
            sendPixel(res);
            return;
        }
        await registerNewsletterOpen(context, {
            deliveryId: firstQueryParam(req, "delivery"),
            token: firstQueryParam(req, "token"),
        });
        sendPixel(res);
    };
}
/** Click redirect. Fails closed to the site root on an unknown delivery. */
export function createNodeClickHandler(source) {
    return async (req, res) => {
        const context = resolveContext(source);
        if (req.method !== "GET" && req.method !== "HEAD") {
            res.statusCode = 405;
            res.setHeader("Allow", "GET, HEAD");
            res.end();
            return;
        }
        const { location } = await resolveNewsletterClick(context, {
            deliveryId: firstQueryParam(req, "delivery"),
            token: firstQueryParam(req, "token"),
            url: firstQueryParam(req, "url"),
        });
        redirect(res, location, TRACKING_REDIRECT_HEADERS);
    };
}
/**
 * RFC 8058 one-click unsubscribe.
 *
 * `POST` is the mailbox provider acting on its own — no human, no UI — so it
 * applies immediately. `GET` is a person who clicked the link their mail client
 * showed, and goes to the preference centre where they can keep some channels
 * and say why.
 */
export function createNodeUnsubscribeHandler(source) {
    return async (req, res) => {
        const context = resolveContext(source);
        const token = firstQueryParam(req, "token");
        if (req.method === "GET") {
            // No token still goes to the page: it knows how to explain the situation.
            const destination = token
                ? `${context.config.siteUrl}${context.config.unsubscribePath}?token=${encodeURIComponent(token)}`
                : `${context.config.siteUrl}${context.config.unsubscribePath}`;
            redirect(res, destination, { "Cache-Control": "no-store" });
            return;
        }
        if (req.method !== "POST") {
            res.setHeader("Allow", "GET, POST");
            sendJson(res, 405, { error: "method_not_allowed" });
            return;
        }
        if (!token) {
            sendJson(res, 400, { error: "missing_token" });
            return;
        }
        const rawBody = await readTextBody(req);
        const oneClick = new URLSearchParams(rawBody || "").get("List-Unsubscribe") === "One-Click" || !rawBody;
        const result = await applyUnsubscribe(context, { token, oneClick });
        if (!result.ok) {
            // A used or unknown token is answered 200: there is nothing for the
            // provider to retry, and a 5xx would make it keep trying.
            if (result.error === "not_found") {
                sendJson(res, 200, { success: true });
                return;
            }
            sendJson(res, 502, { error: "unsubscribe_failed" });
            return;
        }
        sendJson(res, 200, { success: true });
    };
}
//# sourceMappingURL=handlers.js.map