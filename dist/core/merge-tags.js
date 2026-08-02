/**
 * The tags the dispatcher guarantees a value for. Hosts label them in their own
 * copy — `labelKey` is a translation key, not display text.
 */
export const NEWSLETTER_MERGE_TAGS = [
    { token: "{{user_name}}", labelKey: "user_name" },
    { token: "{{first_name}}", labelKey: "first_name" },
    { token: "{{greeting_name}}", labelKey: "greeting_name" },
    { token: "{{user_email}}", labelKey: "user_email" },
    { token: "{{preferred_language}}", labelKey: "preferred_language" },
    { token: "{{profile_url}}", labelKey: "profile_url" },
    { token: "{{unsubscribe_url}}", labelKey: "unsubscribe_url" },
    { token: "{{site_url}}", labelKey: "site_url" },
    { token: "{{message_name}}", labelKey: "message_name" },
    { token: "{{delivery_type}}", labelKey: "delivery_type" },
    { token: "{{event_type}}", labelKey: "event_type" },
    { token: "{{subscriber_source}}", labelKey: "subscriber_source" },
    { token: "{{today}}", labelKey: "today" },
    { token: "{{current_year}}", labelKey: "current_year" },
];
/** Unknown tokens render empty rather than leaking `{{...}}` into an inbox. */
export function renderMergeTags(template, variables) {
    return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => variables[key] ?? "");
}
const firstNameOf = (name) => {
    if (!name?.trim())
        return "";
    return name.trim().split(/\s+/)[0] ?? "";
};
export function buildMergeVariables(config, params) {
    const now = params.now ?? new Date();
    const firstName = firstNameOf(params.userName);
    return {
        user_name: params.userName?.trim() || "",
        first_name: firstName,
        greeting_name: firstName || params.userName?.trim() || params.anonymousGreeting || "friend",
        user_email: params.userEmail,
        preferred_language: params.preferredLanguage || "",
        profile_url: params.profileId ? config.profileUrl(params.profileId) : "",
        unsubscribe_url: params.unsubscribeUrl,
        site_url: params.siteUrl,
        message_name: params.messageName,
        delivery_type: params.deliveryType,
        event_type: params.eventType || "",
        subscriber_source: params.subscriberSource || "",
        today: now.toISOString().slice(0, 10),
        current_year: String(now.getFullYear()),
    };
}
/**
 * Same shape as a real send, filled with placeholder values, so the composer
 * preview cannot silently diverge from `buildMergeVariables`.
 */
export function buildPreviewVariables(config, params) {
    const sampleName = params.sampleName ?? "Alex";
    const sampleProfileId = params.sampleProfileId ?? "demo-user";
    return buildMergeVariables(config, {
        userName: sampleName,
        userEmail: params.sampleEmail ?? "alex@example.com",
        preferredLanguage: params.language,
        profileId: sampleProfileId,
        siteUrl: config.localizedUrl(params.language, "/"),
        unsubscribeUrl: config.unsubscribeUrl("demo"),
        messageName: params.messageName || "Newsletter",
        deliveryType: "campaign",
        eventType: "subscribed",
        subscriberSource: "profile",
        now: params.now,
    });
}
//# sourceMappingURL=merge-tags.js.map