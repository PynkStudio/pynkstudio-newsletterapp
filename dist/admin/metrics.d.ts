/** Delivery aggregation for the admin console. Pure functions over loaded rows. */
import type { NewsletterDeliveryRow } from "../server/rows.js";
/**
 * Minimum a row needs to be counted. `status` is a plain string so a console
 * typed off generated database types — where the column is `text` — can pass
 * its rows without casting.
 */
export type CountableDelivery = {
    status: string;
    open_count?: number | null;
    click_count?: number | null;
};
export type DeliveryMetrics = {
    total: number;
    /** Reached the provider — queued rows are not counted. */
    sent: number;
    /** Distinct recipients who opened, not the raw open count. */
    opened: number;
    clicked: number;
    suppressed: number;
    failed: number;
};
export declare function aggregateDeliveryMetrics(deliveries: readonly CountableDelivery[]): DeliveryMetrics;
export declare function metricsForMessage(deliveries: readonly (CountableDelivery & Pick<NewsletterDeliveryRow, "newsletter_message_id">)[], messageId: string): DeliveryMetrics;
/** Percentage of sent messages, rounded. Zero when nothing was sent. */
export declare function rate(numerator: number, denominator: number): number;
//# sourceMappingURL=metrics.d.ts.map