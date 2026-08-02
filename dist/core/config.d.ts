/**
 * Every project value the newsletter runtime needs lives here.
 *
 * Nothing else in the package may hard-code a domain, a table name, an RPC
 * name, a language set or a URL shape: if a host needs something different it
 * adds an optional field with a default instead of forking the logic.
 */
export type NewsletterTableMap = {
    /** One row per address that ever opted in. */
    subscribers: string;
    /** Double opt-in tokens produced by the subscribe flow. */
    confirmationTokens: string;
    /** Long-lived per-address tokens embedded in `List-Unsubscribe`. */
    unsubscribeTokens: string;
    /** Free-text/coded reasons collected on the unsubscribe page. */
    unsubscribeFeedback: string;
    /** subscribed/unsubscribed audit trail that drives automations. */
    events: string;
    /** One row per (message, recipient), carrying tracking counters. */
    deliveries: string;
    /** Campaigns and automations authored in the admin console. */
    messages: string;
    /** Per-address channel switches. */
    preferences: string;
    /** Bounces, complaints and global opt-outs. */
    suppressedEmails: string;
    /** Enable/disable + schedule of the built-in automations. */
    systemAutomations: string;
    /** Host user profiles, joined for name and language. */
    profiles: string;
    /** Append-only delivery log shared with the transactional mailer. */
    sendLog: string;
    /** Per-story follow rows, counted on the unsubscribe page. */
    storySubscriptions: string;
};
/** Logical name of a table, independent of what the host actually calls it. */
export type NewsletterTableKey = keyof NewsletterTableMap;
export type NewsletterRpcMap = {
    /** Atomic open counter. Must return boolean. */
    registerOpen: string;
    /** Atomic click counter. Must return boolean — false rejects the redirect. */
    registerClick: string;
    /** Pushes a rendered message onto the host email queue. */
    enqueueEmail: string;
    /** `(_user_id, _role) => boolean`, used to gate admin-triggered dispatch. */
    hasRole: string;
    /** `(p_bucket, p_identifier, p_max_requests, p_window_seconds) => boolean`. */
    consumeRateLimit: string;
};
export type NewsletterInput = {
    /** Public site origin, no trailing slash. */
    siteUrl: string;
    /** Brand name used as the default sender display name. */
    siteName: string;
    /** Domain newsletters are sent from, e.g. `mail.example.com`. */
    senderDomain: string;
    /** Local part of the sending address. Default `support`. */
    senderLocalPart?: string;
    /** Languages a newsletter can be authored in. Default it/en/fr/de/es/pt. */
    supportedLanguages?: readonly string[];
    /** Language used when nothing else resolves. Default `it`. */
    defaultLanguage?: string;
    /**
     * Extra fallback hops before the global default, keyed by language.
     * Default: fr/es/pt fall back to `it`, de falls back to `en`.
     */
    languageFallbacks?: Record<string, readonly string[]>;
    /** Languages the public site is actually published in. Default it/en. */
    siteLanguages?: readonly string[];
    /** Language used for public URLs when none is known. Default `en`. */
    defaultSiteLanguage?: string;
    /** Page that finishes double opt-in. Default `/newsletter/confirm`. */
    confirmPath?: string;
    /** Preference-centre page. Default `/unsubscribe`. */
    unsubscribePath?: string;
    /** RFC 8058 one-click endpoint. Default `/api/email/unsubscribe`. */
    oneClickUnsubscribePath?: string;
    /** Base of the open/click routes. Default `/api/t`. */
    trackingBasePath?: string;
    /** Builds the public profile URL used by the `profile_url` merge tag. */
    profileUrl?: (profileId: string) => string;
    /** Builds a localized public URL. Default `${siteUrl}/${lang}${path}`. */
    localizedUrl?: (language: string | null | undefined, path: string) => string;
    tables?: Partial<NewsletterTableMap>;
    rpc?: Partial<NewsletterRpcMap>;
    /**
     * PostgREST embed used to join the subscriber's profile. Override with the
     * explicit FK hint (`profiles:profiles!<constraint>(...)`) when more than one
     * foreign key connects the two tables and the embed is ambiguous.
     */
    subscriberProfileEmbed?: string;
    /** Column carrying the tenant on scoped tables. Default `tenant_id`. */
    tenantColumn?: string;
    /**
     * Tables that carry the tenant column. Defaults to every newsletter-owned
     * table; `profiles` and `storySubscriptions` are excluded because they belong
     * to the host and are keyed on their own.
     */
    tenantScopedTables?: readonly NewsletterTableKey[];
    /**
     * Upsert conflict target per table, e.g. `{ preferences: "tenant_id,email" }`.
     * A scoped table's natural key includes the tenant column, so the target
     * differs between single- and multi-tenant deployments and cannot live at the
     * call site.
     */
    conflictTargets?: Partial<Record<NewsletterTableKey, string>>;
    /** PGMQ queue the rendered newsletters are pushed onto. */
    queueName?: string;
    /** Rate-limit bucket for public subscribe attempts. */
    subscribeRateLimit?: {
        bucket?: string;
        maxRequests?: number;
        windowSeconds?: number;
    };
    /** How many pending events one dispatch run drains. Default 200. */
    eventBatchSize?: number;
    /** Purpose tag written on queued newsletter payloads. Default `newsletter`. */
    emailPurpose?: string;
};
export type NewsletterConfig = {
    siteUrl: string;
    siteName: string;
    senderDomain: string;
    senderLocalPart: string;
    supportedLanguages: readonly string[];
    defaultLanguage: string;
    languageFallbacks: Record<string, readonly string[]>;
    siteLanguages: readonly string[];
    defaultSiteLanguage: string;
    confirmPath: string;
    unsubscribePath: string;
    oneClickUnsubscribePath: string;
    trackingBasePath: string;
    tables: NewsletterTableMap;
    rpc: NewsletterRpcMap;
    subscriberProfileEmbed: string;
    tenantColumn: string;
    tenantScopedTables: readonly NewsletterTableKey[];
    conflictTargets: Partial<Record<NewsletterTableKey, string>>;
    queueName: string;
    subscribeRateLimit: {
        bucket: string;
        maxRequests: number;
        windowSeconds: number;
    };
    eventBatchSize: number;
    emailPurpose: string;
    /** `Brand <support@mail.example.com>`; `fromName` overrides the display name. */
    fromAddress: (fromName?: string | null) => string;
    localizedUrl: (language: string | null | undefined, path: string) => string;
    profileUrl: (profileId: string) => string;
    confirmUrl: (token: string) => string;
    /** Preference centre link embedded in the newsletter footer. */
    unsubscribeUrl: (token: string, context?: string | null) => string;
    /** `List-Unsubscribe` target. Lives on the brand domain on purpose. */
    oneClickUnsubscribeUrl: (token: string) => string;
    trackingUrls: (deliveryId: string, token: string) => {
        open: string;
        clickBase: string;
    };
};
export declare function resolveNewsletterConfig(input: NewsletterInput): NewsletterConfig;
//# sourceMappingURL=config.d.ts.map