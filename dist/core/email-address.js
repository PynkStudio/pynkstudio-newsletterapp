/** Address normalization and validation for public-facing endpoints. */
/**
 * Deliberately stricter than the usual `[^\s@]+@[^\s@]+\.[^\s@]+`.
 *
 * That pattern accepts commas and parentheses, which are metacharacters inside
 * a PostgREST filter — an address containing them can change the meaning of a
 * query built by interpolation.
 */
const EMAIL_PATTERN = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
export function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}
export function isValidEmail(email) {
    return email.length <= 254 && EMAIL_PATTERN.test(email);
}
/** `m***@example.com` — safe to put in logs. */
export function redactEmail(email) {
    const [local, domain] = email.split("@");
    if (!local || !domain)
        return "***";
    return `${local[0]}***@${domain}`;
}
//# sourceMappingURL=email-address.js.map