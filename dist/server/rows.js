/** Row shapes the server modules read. Hosts may add columns; these are the minimum. */
/** PostgREST embeds resolve to an object or a single-element array. */
export function firstEmbedded(value) {
    if (!value)
        return null;
    return Array.isArray(value) ? (value[0] ?? null) : value;
}
//# sourceMappingURL=rows.js.map