/** Delivery aggregation for the admin console. Pure functions over loaded rows. */
import type { NewsletterDeliveryRow } from "../server/rows.js";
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
export declare function aggregateDeliveryMetrics(deliveries: readonly Pick<NewsletterDeliveryRow, "status" | "open_count" | "click_count">[]): DeliveryMetrics;
export declare function metricsForMessage(deliveries: readonly NewsletterDeliveryRow[], messageId: string): DeliveryMetrics;
/** Percentage of sent messages, rounded. Zero when nothing was sent. */
export declare function rate(numerator: number, denominator: number): number;
//# sourceMappingURL=metrics.d.ts.map