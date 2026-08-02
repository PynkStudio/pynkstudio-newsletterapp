/**
 * Minimal `(req, res)` shapes for hand-rolled Node/Vercel functions.
 *
 * Structural rather than imported from `@vercel/node`, so the package needs no
 * runtime dependency and still accepts a real Vercel request.
 */
export function firstQueryParam(req, key) {
    if (!req.url)
        return null;
    try {
        // The base is irrelevant: only the query is read, and `req.url` on a Node
        // server is path-relative.
        return new URL(req.url, "http://localhost").searchParams.get(key);
    }
    catch {
        return null;
    }
}
export function sendJson(res, status, payload) {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(payload));
}
export function redirect(res, location, headers = {}) {
    res.statusCode = 302;
    res.setHeader("Location", location);
    for (const [name, value] of Object.entries(headers)) {
        res.setHeader(name, value);
    }
    res.end();
}
/** Reads the raw body, tolerating a host that already parsed it. */
export async function readTextBody(req) {
    if (typeof req.body === "string")
        return req.body;
    if (req.body && typeof req.body === "object") {
        // Vercel pre-parses form bodies into an object.
        return new URLSearchParams(req.body).toString();
    }
    if (typeof req.on !== "function")
        return "";
    return await new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => {
            data += String(chunk);
        });
        req.on("end", () => resolve(data));
        req.on("error", (error) => reject(error));
    });
}
export async function readJsonBody(req) {
    if (req.body && typeof req.body === "object")
        return req.body;
    const raw = await readTextBody(req);
    if (!raw)
        return {};
    try {
        return JSON.parse(raw);
    }
    catch {
        return {};
    }
}
export function headerValue(req, name) {
    const value = req.headers[name.toLowerCase()] ?? req.headers[name];
    const resolved = Array.isArray(value) ? value[0] : value;
    return resolved?.trim() || null;
}
//# sourceMappingURL=http.js.map