/**
 * Language normalization and the translated-field fallback chain.
 *
 * A newsletter is authored per language and a recipient may have a preferred
 * and a secondary language. Rather than fail when a translation is missing, we
 * walk an explicit chain and record which language actually rendered — the
 * delivery row stores that, not the requested one.
 */
import type { NewsletterConfig } from "./config.js";
export type TranslationRecord = Record<string, string>;
export type TranslatedEntry = {
    value: string;
    /** The language the returned value was actually taken from. */
    language: string;
};
export declare function normalizeLanguage(config: NewsletterConfig, value?: string | null): string;
/**
 * Ordered, de-duplicated list of languages to try: preferred, secondary, the
 * configured per-language hops, then the global default and every remaining
 * site language.
 */
export declare function buildFallbackLanguages(config: NewsletterConfig, preferred?: string | null, secondary?: string | null): string[];
export declare function parseTranslations(value: unknown): TranslationRecord;
/**
 * Resolves a `{ it: "...", en: "..." }` column for one recipient. Falls back to
 * any non-empty translation before giving up, so a message authored in a single
 * language still reaches everybody.
 */
export declare function resolveTranslatedEntry(config: NewsletterConfig, value: unknown, preferred?: string | null, secondary?: string | null): TranslatedEntry;
/**
 * Same fallback chain as `resolveTranslatedEntry`, for content models that keep
 * one column per language (`title_it`, `title_en`) instead of a JSON map.
 */
export declare function localizeValue(config: NewsletterConfig, language: string | null | undefined, values: Record<string, string | null | undefined>, fallback?: string): string;
//# sourceMappingURL=language.d.ts.map