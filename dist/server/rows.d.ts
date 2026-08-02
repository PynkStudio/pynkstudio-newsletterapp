/** Row shapes the server modules read. Hosts may add columns; these are the minimum. */
import type { NewsletterPreferences } from "../core/preferences.js";
export type NewsletterProfileRow = {
    id: string;
    name?: string | null;
    email?: string | null;
    preferred_language?: string | null;
    secondary_language?: string | null;
};
export type NewsletterSubscriberRow = {
    id: string;
    email: string;
    profile_id: string | null;
    preferred_language?: string | null;
    source?: string | null;
    subscribed: boolean;
    unsubscribed_at?: string | null;
    /** Embedded profile — PostgREST returns an object or a single-element array. */
    profiles?: NewsletterProfileRow | NewsletterProfileRow[] | null;
};
export type NewsletterMessageKind = "campaign" | "automation";
export type NewsletterAutomationTrigger = "subscribed" | "unsubscribed";
export type NewsletterMessageRow = {
    id: string;
    name: string;
    kind: NewsletterMessageKind;
    status: string;
    automation_trigger: NewsletterAutomationTrigger | null;
    automation_delay_minutes: number | null;
    scheduled_at: string | null;
    from_name: string | null;
    subject_translations: Record<string, string> | null;
    preheader_translations: Record<string, string> | null;
    body_html_translations: Record<string, string> | null;
    body_json_translations: Record<string, unknown> | null;
    sent_at?: string | null;
    last_queued_at?: string | null;
};
export type NewsletterDeliveryStatus = "queued" | "sent" | "opened" | "clicked" | "failed" | "suppressed";
export type NewsletterDeliveryRow = {
    id: string;
    newsletter_message_id: string;
    newsletter_event_id: string | null;
    subscriber_id: string | null;
    delivery_type: NewsletterMessageKind;
    recipient_email: string;
    recipient_language: string;
    status: NewsletterDeliveryStatus;
    tracker_token: string;
    message_id: string;
    error_message?: string | null;
    open_count?: number | null;
    click_count?: number | null;
    metadata?: Record<string, unknown> | null;
};
export type NewsletterEventType = "subscribed" | "unsubscribed";
export type NewsletterEventRow = {
    id: string;
    subscriber_id: string | null;
    email: string;
    event_type: NewsletterEventType;
    preferred_language: string | null;
    occurred_at: string;
    processed_at?: string | null;
    processing_note?: string | null;
};
export type SuppressionReason = "bounce" | "complaint" | "unsubscribe";
export type NewsletterPreferenceRow = Partial<NewsletterPreferences> & {
    email: string;
    updated_at?: string;
};
/** PostgREST embeds resolve to an object or a single-element array. */
export declare function firstEmbedded<T>(value: T | T[] | null | undefined): T | null;
//# sourceMappingURL=rows.d.ts.map