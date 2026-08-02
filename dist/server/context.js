/**
 * The contract between the package and its host.
 *
 * Everything environment-specific — the database client, the email renderer,
 * the transactional sender, auth — is injected here, which is why the package
 * depends on neither `@supabase/supabase-js` nor any email library, and runs
 * unchanged on Deno edge functions and Node serverless.
 */
export const resolveContext = (source) => typeof source === "function" ? source() : source;
export function requireRenderer(context) {
    if (!context.renderNewsletter) {
        throw new Error("newsletterapp: renderNewsletter is required to dispatch a campaign");
    }
    return context.renderNewsletter;
}
export function requireTemplateSender(context) {
    if (!context.sendTemplate) {
        throw new Error("newsletterapp: sendTemplate is required to send transactional newsletter mail");
    }
    return context.sendTemplate;
}
export const contextNow = (context) => context.now ? context.now() : new Date();
export const contextUUID = (context) => context.randomUUID ? context.randomUUID() : crypto.randomUUID();
/** Opaque token: a UUID with the dashes removed. */
export const contextToken = (context) => contextUUID(context).replaceAll("-", "");
export const contextLogger = (context) => context.logger ?? {
    info: (message, meta) => console.log(message, meta ?? ""),
    warn: (message, meta) => console.warn(message, meta ?? ""),
    error: (message, meta) => console.error(message, meta ?? ""),
};
export async function enqueueEmail(context, payload) {
    if (context.enqueueEmail) {
        return context.enqueueEmail(payload);
    }
    const { error } = await context.db.rpc(context.config.rpc.enqueueEmail, {
        queue_name: context.config.queueName,
        payload,
    });
    return { error };
}
/**
 * Constant-time string comparison for the cron secret. A short-circuiting
 * compare on a shared secret leaks its prefix through timing.
 */
export function timingSafeEqual(a, b) {
    if (a.length !== b.length)
        return false;
    let mismatch = 0;
    for (let index = 0; index < a.length; index += 1) {
        mismatch |= a.charCodeAt(index) ^ b.charCodeAt(index);
    }
    return mismatch === 0;
}
//# sourceMappingURL=context.js.map