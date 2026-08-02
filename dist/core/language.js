const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
export function normalizeLanguage(config, value) {
    const normalized = value?.trim().toLowerCase();
    if (!normalized)
        return config.defaultLanguage;
    return config.supportedLanguages.includes(normalized) ? normalized : config.defaultLanguage;
}
/**
 * Ordered, de-duplicated list of languages to try: preferred, secondary, the
 * configured per-language hops, then the global default and every remaining
 * site language.
 */
export function buildFallbackLanguages(config, preferred, secondary) {
    const normalizedPreferred = normalizeLanguage(config, preferred);
    const fallbacks = new Set([normalizedPreferred]);
    if (secondary && secondary.trim()) {
        fallbacks.add(normalizeLanguage(config, secondary));
    }
    for (const hop of config.languageFallbacks[normalizedPreferred] ?? []) {
        fallbacks.add(hop);
    }
    fallbacks.add(config.defaultLanguage);
    for (const language of config.siteLanguages) {
        fallbacks.add(language);
    }
    return [...fallbacks];
}
export function parseTranslations(value) {
    if (!isRecord(value))
        return {};
    return Object.fromEntries(Object.entries(value).filter(([key, entryValue]) => typeof key === "string" && typeof entryValue === "string"));
}
/**
 * Resolves a `{ it: "...", en: "..." }` column for one recipient. Falls back to
 * any non-empty translation before giving up, so a message authored in a single
 * language still reaches everybody.
 */
export function resolveTranslatedEntry(config, value, preferred, secondary) {
    const translations = parseTranslations(value);
    for (const language of buildFallbackLanguages(config, preferred, secondary)) {
        const translated = translations[language];
        if (translated && translated.trim()) {
            return { value: translated, language };
        }
    }
    const firstEntry = Object.entries(translations).find(([, translated]) => translated?.trim());
    if (firstEntry) {
        return { language: firstEntry[0], value: firstEntry[1] };
    }
    return { language: normalizeLanguage(config, preferred), value: "" };
}
/**
 * Same fallback chain as `resolveTranslatedEntry`, for content models that keep
 * one column per language (`title_it`, `title_en`) instead of a JSON map.
 */
export function localizeValue(config, language, values, fallback = "") {
    const entry = resolveTranslatedEntry(config, Object.fromEntries(Object.entries(values).filter((pair) => typeof pair[1] === "string")), language);
    return entry.value.trim() || fallback;
}
//# sourceMappingURL=language.js.map