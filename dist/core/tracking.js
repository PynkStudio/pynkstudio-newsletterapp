/** Open/click tracking primitives, free of any I/O. */
/**
 * 1×1 transparent GIF. Inlined so the open route never touches the filesystem.
 *
 * The type is left to inference on purpose: annotating it `Uint8Array` widens
 * the buffer parameter to `ArrayBufferLike`, which `Response` will not accept
 * as a body.
 */
export const TRACKING_PIXEL_GIF = Uint8Array.from([
    71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 33, 249, 4, 1, 0, 0, 1, 0,
    44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
]);
export const TRACKING_PIXEL_HEADERS = {
    "Content-Type": "image/gif",
    "Cache-Control": "no-store, max-age=0",
    "Content-Length": String(TRACKING_PIXEL_GIF.byteLength),
};
export const TRACKING_REDIRECT_HEADERS = {
    "Cache-Control": "no-store, max-age=0",
    "Referrer-Policy": "no-referrer",
};
/**
 * Accepts only absolute http(s) targets.
 *
 * The click route redirects to whatever comes back from here, so anything this
 * lets through is a redirect the brand's domain will perform on request.
 */
export function parseClickTarget(rawTarget) {
    if (!rawTarget)
        return null;
    for (const candidate of [rawTarget, safeDecode(rawTarget)]) {
        if (!candidate)
            continue;
        try {
            const parsed = new URL(candidate);
            if (parsed.protocol === "http:" || parsed.protocol === "https:") {
                return parsed.toString();
            }
        }
        catch {
            // try the next candidate
        }
    }
    return null;
}
const safeDecode = (value) => {
    try {
        return decodeURIComponent(value);
    }
    catch {
        return null;
    }
};
//# sourceMappingURL=tracking.js.map