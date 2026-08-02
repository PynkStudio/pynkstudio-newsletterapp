/**
 * Every project value the newsletter runtime needs lives here.
 *
 * Nothing else in the package may hard-code a domain, a table name, an RPC
 * name, a language set or a URL shape: if a host needs something different it
 * adds an optional field with a default instead of forking the logic.
 */
const DEFAULT_TABLES = {
    subscribers: "newsletter_subscribers",
    confirmationTokens: "newsletter_confirmation_tokens",
    unsubscribeTokens: "email_unsubscribe_tokens",
    unsubscribeFeedback: "newsletter_unsubscribe_feedback",
    events: "newsletter_events",
    deliveries: "newsletter_deliveries",
    messages: "newsletter_messages",
    preferences: "email_notification_preferences",
    suppressedEmails: "suppressed_emails",
    systemAutomations: "system_email_automations",
    profiles: "profiles",
    sendLog: "email_send_log",
    storySubscriptions: "story_subscriptions",
};
const DEFAULT_RPC = {
    registerOpen: "newsletter_register_open",
    registerClick: "newsletter_register_click",
    enqueueEmail: "enqueue_email",
    hasRole: "has_role",
    consumeRateLimit: "consume_rate_limit",
};
/**
 * Everything the newsletter owns. `profiles` and `storySubscriptions` belong to
 * the host: they are keyed on their own and are not filtered by tenant here.
 */
const DEFAULT_TENANT_SCOPED_TABLES = [
    "subscribers",
    "confirmationTokens",
    "unsubscribeTokens",
    "unsubscribeFeedback",
    "events",
    "deliveries",
    "messages",
    "preferences",
    "suppressedEmails",
    "systemAutomations",
    "sendLog",
];
/** Single-tenant defaults; a scoped host restates these with the tenant column. */
const DEFAULT_CONFLICT_TARGETS = {
    suppressedEmails: "email",
};
const DEFAULT_LANGUAGE_FALLBACKS = {
    fr: ["it"],
    es: ["it"],
    pt: ["it"],
    de: ["en"],
};
const stripTrailingSlash = (value) => value.replace(/\/+$/, "");
const withLeadingSlash = (value) => (value.startsWith("/") ? value : `/${value}`);
export function resolveNewsletterConfig(input) {
    const siteUrl = stripTrailingSlash(input.siteUrl);
    const senderLocalPart = input.senderLocalPart ?? "support";
    const supportedLanguages = input.supportedLanguages ?? ["it", "en", "fr", "de", "es", "pt"];
    const defaultLanguage = input.defaultLanguage ?? "it";
    const siteLanguages = input.siteLanguages ?? ["it", "en"];
    const defaultSiteLanguage = input.defaultSiteLanguage ?? "en";
    const confirmPath = withLeadingSlash(input.confirmPath ?? "/newsletter/confirm");
    const unsubscribePath = withLeadingSlash(input.unsubscribePath ?? "/unsubscribe");
    const oneClickUnsubscribePath = withLeadingSlash(input.oneClickUnsubscribePath ?? "/api/email/unsubscribe");
    const trackingBasePath = withLeadingSlash(input.trackingBasePath ?? "/api/t");
    const localizedUrl = input.localizedUrl ??
        ((language, path) => {
            const code = (language ?? "").toLowerCase().split("-")[0];
            const resolved = siteLanguages.includes(code) ? code : defaultSiteLanguage;
            const clean = path && path !== "/" ? withLeadingSlash(path) : "";
            return `${siteUrl}/${resolved}${clean}`;
        });
    return {
        siteUrl,
        siteName: input.siteName,
        senderDomain: input.senderDomain,
        senderLocalPart,
        supportedLanguages,
        defaultLanguage,
        languageFallbacks: input.languageFallbacks ?? DEFAULT_LANGUAGE_FALLBACKS,
        siteLanguages,
        defaultSiteLanguage,
        confirmPath,
        unsubscribePath,
        oneClickUnsubscribePath,
        trackingBasePath,
        tables: { ...DEFAULT_TABLES, ...input.tables },
        rpc: { ...DEFAULT_RPC, ...input.rpc },
        subscriberProfileEmbed: input.subscriberProfileEmbed ?? "profiles(name, preferred_language, secondary_language)",
        tenantColumn: input.tenantColumn ?? "tenant_id",
        tenantScopedTables: input.tenantScopedTables ?? DEFAULT_TENANT_SCOPED_TABLES,
        conflictTargets: { ...DEFAULT_CONFLICT_TARGETS, ...input.conflictTargets },
        queueName: input.queueName ?? "transactional_emails",
        subscribeRateLimit: {
            bucket: input.subscribeRateLimit?.bucket ?? "newsletter-subscribe",
            maxRequests: input.subscribeRateLimit?.maxRequests ?? 10,
            windowSeconds: input.subscribeRateLimit?.windowSeconds ?? 3600,
        },
        eventBatchSize: input.eventBatchSize ?? 200,
        emailPurpose: input.emailPurpose ?? "newsletter",
        fromAddress: (fromName) => `${fromName?.trim() || input.siteName} <${senderLocalPart}@${input.senderDomain}>`,
        localizedUrl,
        profileUrl: input.profileUrl ?? ((profileId) => `${siteUrl}/profile/${profileId}`),
        confirmUrl: (token) => `${siteUrl}${confirmPath}?token=${encodeURIComponent(token)}`,
        unsubscribeUrl: (token, context) => context
            ? `${siteUrl}${unsubscribePath}?token=${encodeURIComponent(token)}&context=${encodeURIComponent(context)}`
            : `${siteUrl}${unsubscribePath}?token=${encodeURIComponent(token)}`,
        oneClickUnsubscribeUrl: (token) => `${siteUrl}${oneClickUnsubscribePath}?token=${encodeURIComponent(token)}`,
        trackingUrls: (deliveryId, token) => {
            const query = `delivery=${encodeURIComponent(deliveryId)}&token=${encodeURIComponent(token)}`;
            return {
                open: `${siteUrl}${trackingBasePath}/open?${query}`,
                clickBase: `${siteUrl}${trackingBasePath}/click?${query}`,
            };
        },
    };
}
//# sourceMappingURL=config.js.map