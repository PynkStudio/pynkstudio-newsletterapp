/** Shared response helpers for the Fetch-API handlers. */
export declare const CORS_HEADERS: Record<string, string>;
export declare function jsonResponse(data: Record<string, unknown>, status?: number): Response;
export declare function preflightResponse(): Response;
export declare function methodNotAllowed(allow: string): Response;
export declare function readJsonBody(request: Request): Promise<Record<string, unknown>>;
export declare function bearerToken(request: Request): string | null;
/**
 * Best-effort client IP. Only used for rate-limit bucketing, so a spoofed
 * header costs an attacker their own bucket, not somebody else's access.
 */
export declare function clientIp(request: Request): string | null;
//# sourceMappingURL=responses.d.ts.map