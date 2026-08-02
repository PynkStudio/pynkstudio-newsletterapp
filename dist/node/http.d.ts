/**
 * Minimal `(req, res)` shapes for hand-rolled Node/Vercel functions.
 *
 * Structural rather than imported from `@vercel/node`, so the package needs no
 * runtime dependency and still accepts a real Vercel request.
 */
export interface NodeRequest {
    method?: string;
    headers: Record<string, string | string[] | undefined>;
    url?: string;
    on?(event: string, listener: (chunk: unknown) => void): void;
    body?: unknown;
}
export interface NodeResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    /** Accepts binary payloads too — the tracking pixel is a `Uint8Array`. */
    end(body?: string | Uint8Array): void;
}
export declare function firstQueryParam(req: NodeRequest, key: string): string | null;
export declare function sendJson(res: NodeResponse, status: number, payload: unknown): void;
export declare function redirect(res: NodeResponse, location: string, headers?: Record<string, string>): void;
/** Reads the raw body, tolerating a host that already parsed it. */
export declare function readTextBody(req: NodeRequest): Promise<string>;
export declare function readJsonBody<T = Record<string, unknown>>(req: NodeRequest): Promise<T>;
export declare function headerValue(req: NodeRequest, name: string): string | null;
//# sourceMappingURL=http.d.ts.map