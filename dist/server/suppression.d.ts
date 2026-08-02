import { type NewsletterContext } from "./context.js";
import type { SuppressionReason } from "./rows.js";
export type SuppressionEvent = {
    email: string;
    reason: SuppressionReason;
    /** Provider message id, when the event can be traced to one send. */
    messageId?: string | null;
    metadata?: Record<string, unknown> | null;
};
export type SuppressionResult = {
    ok: true;
} | {
    ok: false;
    error: "invalid_payload" | "failed";
};
/** Parses a provider webhook body, accepting both bare and `{ data: … }` envelopes. */
export declare function parseSuppressionEvent(body: unknown): SuppressionEvent | null;
export declare function applySuppressionEvent(context: NewsletterContext, event: SuppressionEvent): Promise<SuppressionResult>;
//# sourceMappingURL=suppression.d.ts.map