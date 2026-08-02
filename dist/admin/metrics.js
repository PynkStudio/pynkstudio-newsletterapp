/** Statuses that mean the message left the queue. */
const SENT_STATUSES = new Set(["sent", "opened", "clicked"]);
export function aggregateDeliveryMetrics(deliveries) {
    let sent = 0;
    let opened = 0;
    let clicked = 0;
    let suppressed = 0;
    let failed = 0;
    for (const delivery of deliveries) {
        if (SENT_STATUSES.has(delivery.status))
            sent += 1;
        if ((delivery.open_count ?? 0) > 0)
            opened += 1;
        if ((delivery.click_count ?? 0) > 0)
            clicked += 1;
        if (delivery.status === "suppressed")
            suppressed += 1;
        if (delivery.status === "failed")
            failed += 1;
    }
    return { total: deliveries.length, sent, opened, clicked, suppressed, failed };
}
export function metricsForMessage(deliveries, messageId) {
    return aggregateDeliveryMetrics(deliveries.filter((delivery) => delivery.newsletter_message_id === messageId));
}
/** Percentage of sent messages, rounded. Zero when nothing was sent. */
export function rate(numerator, denominator) {
    if (denominator <= 0)
        return 0;
    return Math.round((numerator / denominator) * 100);
}
//# sourceMappingURL=metrics.js.map