/** Address normalization and validation for public-facing endpoints. */
export declare function normalizeEmail(value: unknown): string;
export declare function isValidEmail(email: string): boolean;
/** `m***@example.com` — safe to put in logs. */
export declare function redactEmail(email: string): string;
//# sourceMappingURL=email-address.d.ts.map