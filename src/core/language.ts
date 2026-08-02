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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function normalizeLanguage(config: NewsletterConfig, value?: string | null): string {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return config.defaultLanguage;
  return config.supportedLanguages.includes(normalized) ? normalized : config.defaultLanguage;
}

/**
 * Ordered, de-duplicated list of languages to try: preferred, secondary, the
 * configured per-language hops, then the global default and every remaining
 * site language.
 */
export function buildFallbackLanguages(
  config: NewsletterConfig,
  preferred?: string | null,
  secondary?: string | null,
): string[] {
  const normalizedPreferred = normalizeLanguage(config, preferred);
  const fallbacks = new Set<string>([normalizedPreferred]);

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

export function parseTranslations(value: unknown): TranslationRecord {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, entryValue]) => typeof key === "string" && typeof entryValue === "string",
    ),
  ) as TranslationRecord;
}

/**
 * Resolves a `{ it: "...", en: "..." }` column for one recipient. Falls back to
 * any non-empty translation before giving up, so a message authored in a single
 * language still reaches everybody.
 */
export function resolveTranslatedEntry(
  config: NewsletterConfig,
  value: unknown,
  preferred?: string | null,
  secondary?: string | null,
): TranslatedEntry {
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
export function localizeValue(
  config: NewsletterConfig,
  language: string | null | undefined,
  values: Record<string, string | null | undefined>,
  fallback = "",
): string {
  const entry = resolveTranslatedEntry(
    config,
    Object.fromEntries(
      Object.entries(values).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
    ),
    language,
  );

  return entry.value.trim() || fallback;
}
