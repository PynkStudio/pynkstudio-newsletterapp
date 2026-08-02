/** Open/click tracking primitives, free of any I/O. */
/**
 * 1×1 transparent GIF. Inlined so the open route never touches the filesystem.
 *
 * The type is left to inference on purpose: annotating it `Uint8Array` widens
 * the buffer parameter to `ArrayBufferLike`, which `Response` will not accept
 * as a body.
 */
export declare const TRACKING_PIXEL_GIF: Uint8Array<ArrayBuffer>;
export declare const TRACKING_PIXEL_HEADERS: Record<string, string>;
export declare const TRACKING_REDIRECT_HEADERS: Record<string, string>;
/**
 * Accepts only absolute http(s) targets.
 *
 * The click route redirects to whatever comes back from here, so anything this
 * lets through is a redirect the brand's domain will perform on request.
 */
export declare function parseClickTarget(rawTarget: string | null | undefined): string | null;
//# sourceMappingURL=tracking.d.ts.map