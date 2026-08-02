import { type NewsletterContext } from "./context.js";
import { type NewsletterSubscriberRow } from "./rows.js";
export type DispatchSummary = {
    campaignsQueued: number;
    automationsQueued: number;
    suppressed: number;
    failed: number;
    skipped: number;
    processedEvents: number;
    digestQueued: number;
};
export type DispatchOptions = {
    /** Dispatch a single message instead of everything that is due. */
    messageId?: string | null;
    /** Drain pending subscribe/unsubscribe events. Defaults to true when no `messageId`. */
    processEvents?: boolean;
    /**
     * Runs the host's digest for a time range. Omit and the digest automation is
     * skipped — the digest's content model belongs to the host, not here.
     */
    runDigest?: (range: {
        startDate: string;
        endDate: string;
    }) => Promise<{
        queued: number;
    }>;
    /**
     * Called once after a run that queued something, so a host can kick its email
     * worker instead of waiting for the next cron tick.
     */
    afterQueue?: (summary: DispatchSummary) => Promise<void>;
};
export declare function dispatchNewsletters(context: NewsletterContext, options?: DispatchOptions): Promise<DispatchSummary>;
/**
 * Subscribers whose preferences still allow a campaign.
 *
 * The preference row is authoritative when present; an address with no row is
 * treated as opted in, which is what keeps addresses collected before the
 * preferences table existed reachable.
 */
export declare function loadActiveRecipients(context: NewsletterContext): Promise<NewsletterSubscriberRow[]>;
//# sourceMappingURL=dispatch.d.ts.map