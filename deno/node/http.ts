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

export function firstQueryParam(req: NodeRequest, key: string): string | null {
  if (!req.url) return null;
  try {
    // The base is irrelevant: only the query is read, and `req.url` on a Node
    // server is path-relative.
    return new URL(req.url, "http://localhost").searchParams.get(key);
  } catch {
    return null;
  }
}

export function sendJson(res: NodeResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

export function redirect(res: NodeResponse, location: string, headers: Record<string, string> = {}): void {
  res.statusCode = 302;
  res.setHeader("Location", location);
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  res.end();
}

/** Reads the raw body, tolerating a host that already parsed it. */
export async function readTextBody(req: NodeRequest): Promise<string> {
  if (typeof req.body === "string") return req.body;
  if (req.body && typeof req.body === "object") {
    // Vercel pre-parses form bodies into an object.
    return new URLSearchParams(req.body as Record<string, string>).toString();
  }
  if (typeof req.on !== "function") return "";

  return await new Promise<string>((resolve, reject) => {
    let data = "";
    req.on!("data", (chunk) => {
      data += String(chunk);
    });
    req.on!("end", () => resolve(data));
    req.on!("error", (error) => reject(error));
  });
}

export async function readJsonBody<T = Record<string, unknown>>(req: NodeRequest): Promise<T> {
  if (req.body && typeof req.body === "object") return req.body as T;

  const raw = await readTextBody(req);
  if (!raw) return {} as T;

  try {
    return JSON.parse(raw) as T;
  } catch {
    return {} as T;
  }
}

export function headerValue(req: NodeRequest, name: string): string | null {
  const value = req.headers[name.toLowerCase()] ?? req.headers[name];
  const resolved = Array.isArray(value) ? value[0] : value;
  return resolved?.trim() || null;
}
