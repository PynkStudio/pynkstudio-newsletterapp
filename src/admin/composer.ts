/**
 * Admin composer logic: the per-language form state, its validation, and the
 * row it produces.
 *
 * Isomorphic and copy-free. The console owns the markup and the labels; what
 * lives here is the part that must not drift from the dispatcher — which
 * languages are mandatory, what counts as a body, and how a form becomes a
 * `newsletter_messages` row.
 */
import type { NewsletterAutomationTrigger, NewsletterMessageKind } from "../server/rows.js";

/** How one language's body was authored. */
export type NewsletterBodyMode = "richtext" | "html";

export type TranslationStringMap = Record<string, string>;
export type TranslationJsonMap = Record<string, unknown>;
export type TranslationBodyModeMap = Record<string, NewsletterBodyMode>;

export type ComposerLanguages = {
  /** Every language the composer offers. */
  all: readonly string[];
  /** Languages a message cannot be saved or dispatched without. */
  required: readonly string[];
};

export type NewsletterFormState = {
  id: string | null;
  name: string;
  kind: NewsletterMessageKind;
  fromName: string;
  /** `datetime-local` value, i.e. local wall time with no zone. */
  scheduledAt: string;
  automationTrigger: NewsletterAutomationTrigger;
  automationDelayMinutes: number;
  automationActive: boolean;
  subjectTranslations: TranslationStringMap;
  preheaderTranslations: TranslationStringMap;
  bodyHtmlTranslations: TranslationStringMap;
  bodyJsonTranslations: TranslationJsonMap;
  bodyModeTranslations: TranslationBodyModeMap;
};

export const createEmptyStringTranslations = (
  languages: ComposerLanguages,
): TranslationStringMap => Object.fromEntries(languages.all.map((code) => [code, ""]));

export const createEmptyJsonTranslations = (languages: ComposerLanguages): TranslationJsonMap =>
  Object.fromEntries(languages.all.map((code) => [code, null]));

export const createEmptyBodyModes = (languages: ComposerLanguages): TranslationBodyModeMap =>
  Object.fromEntries(languages.all.map((code) => [code, "richtext" as const]));

export function createEmptyFormState(
  languages: ComposerLanguages,
  defaults: { fromName?: string } = {},
): NewsletterFormState {
  return {
    id: null,
    name: "",
    kind: "campaign",
    fromName: defaults.fromName ?? "",
    scheduledAt: "",
    automationTrigger: "subscribed",
    automationDelayMinutes: 0,
    automationActive: true,
    subjectTranslations: createEmptyStringTranslations(languages),
    preheaderTranslations: createEmptyStringTranslations(languages),
    bodyHtmlTranslations: createEmptyStringTranslations(languages),
    bodyJsonTranslations: createEmptyJsonTranslations(languages),
    bodyModeTranslations: createEmptyBodyModes(languages),
  };
}

export function parseStringTranslations(
  value: unknown,
  languages: ComposerLanguages,
): TranslationStringMap {
  const next = createEmptyStringTranslations(languages);
  if (!value || typeof value !== "object" || Array.isArray(value)) return next;

  for (const code of languages.all) {
    const entry = (value as Record<string, unknown>)[code];
    if (typeof entry === "string") next[code] = entry;
  }

  return next;
}

export function parseJsonTranslations(
  value: unknown,
  languages: ComposerLanguages,
): TranslationJsonMap {
  const next = createEmptyJsonTranslations(languages);
  if (!value || typeof value !== "object" || Array.isArray(value)) return next;

  for (const code of languages.all) {
    const entry = (value as Record<string, unknown>)[code];
    if (entry) next[code] = entry;
  }

  return next;
}

/**
 * Resolves each language's editing mode.
 *
 * A body that has HTML but no rich-text document was written before the
 * rich-text editor existed (or pasted as raw HTML); opening it in rich-text
 * mode would show an empty editor and silently discard the content on save, so
 * it is forced to `html`.
 */
export function parseBodyModes(
  value: unknown,
  bodyJsonTranslations: TranslationJsonMap,
  bodyHtmlTranslations: TranslationStringMap,
  languages: ComposerLanguages,
): TranslationBodyModeMap {
  const next = createEmptyBodyModes(languages);

  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const code of languages.all) {
      const entry = (value as Record<string, unknown>)[code];
      if (entry === "html" || entry === "richtext") next[code] = entry;
    }
  }

  for (const code of languages.all) {
    if (
      next[code] === "richtext" &&
      !bodyJsonTranslations[code] &&
      (bodyHtmlTranslations[code] ?? "").trim()
    ) {
      next[code] = "html";
    }
  }

  return next;
}

/** Drops empty languages so a partially translated message stores only what exists. */
export const compactStringTranslations = (value: TranslationStringMap): Record<string, string> =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry.trim().length > 0));

export const compactJsonTranslations = (value: TranslationJsonMap): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => Boolean(entry)));

export const hasJsonValue = (value: unknown): boolean =>
  Boolean(
    value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0,
  );

/** A language has a body when either representation carries content. */
export function hasBodyForLanguage(
  bodyHtmlTranslations: TranslationStringMap,
  bodyJsonTranslations: TranslationJsonMap,
  language: string,
): boolean {
  return (
    (bodyHtmlTranslations[language] ?? "").trim().length > 0 ||
    hasJsonValue(bodyJsonTranslations[language])
  );
}

/** Same fallback order the composer preview should show. */
export function resolvePreviewValue(
  values: TranslationStringMap,
  selectedLanguage: string,
  languages: ComposerLanguages,
): string {
  if (values[selectedLanguage]) return values[selectedLanguage];

  for (const code of languages.required) {
    if (values[code]) return values[code];
  }

  return Object.values(values).find(Boolean) ?? "";
}

export type MissingField =
  | { field: "name" }
  | { field: "subject"; language: string }
  | { field: "body"; language: string };

/**
 * What is still missing before a message can be sent. Returned structurally so
 * the console renders it in its own language.
 */
export function collectMissingFields(
  state: NewsletterFormState,
  languages: ComposerLanguages,
): MissingField[] {
  const missing: MissingField[] = [];

  if (!state.name.trim()) missing.push({ field: "name" });

  for (const language of languages.required) {
    if (!(state.subjectTranslations[language] ?? "").trim()) {
      missing.push({ field: "subject", language });
    }
    if (!hasBodyForLanguage(state.bodyHtmlTranslations, state.bodyJsonTranslations, language)) {
      missing.push({ field: "body", language });
    }
  }

  return missing;
}

export type MessageReadiness = { ready: boolean; missing: MissingField[] };

/**
 * Same check as `collectMissingFields`, against a stored row.
 *
 * The translation columns are typed `unknown` because a console typed off
 * generated database types sees them as a generic JSON union; parsing tolerates
 * anything.
 */
export function getMessageReadiness(
  message: {
    subject_translations?: unknown;
    body_html_translations?: unknown;
    body_json_translations?: unknown;
  },
  languages: ComposerLanguages,
): MessageReadiness {
  const subjectTranslations = parseStringTranslations(message.subject_translations, languages);
  const bodyHtmlTranslations = parseStringTranslations(message.body_html_translations, languages);
  const bodyJsonTranslations = parseJsonTranslations(message.body_json_translations, languages);

  const missing: MissingField[] = [];
  for (const language of languages.required) {
    if (!subjectTranslations[language].trim()) missing.push({ field: "subject", language });
    if (!hasBodyForLanguage(bodyHtmlTranslations, bodyJsonTranslations, language)) {
      missing.push({ field: "body", language });
    }
  }

  return { ready: missing.length === 0, missing };
}

/**
 * Status a form maps to on save.
 *
 * A campaign with no date is a draft; scheduling one is what arms the
 * dispatcher, so the date field is the publish control.
 */
export function resolveMessageStatus(state: NewsletterFormState): string {
  if (state.kind === "campaign") {
    return state.scheduledAt ? "scheduled" : "draft";
  }
  return state.automationActive ? "active" : "paused";
}

export type MessagePayload = Record<string, unknown>;

/** Turns composer state into a `newsletter_messages` row. */
export function buildMessagePayload(
  state: NewsletterFormState,
  options: { createdBy?: string | null; fallbackFromName?: string; now?: Date } = {},
): MessagePayload {
  const now = options.now ?? new Date();

  return {
    name: state.name.trim(),
    kind: state.kind,
    from_name: state.fromName.trim() || options.fallbackFromName || null,
    scheduled_at:
      state.kind === "campaign" && state.scheduledAt
        ? new Date(state.scheduledAt).toISOString()
        : null,
    automation_trigger: state.kind === "automation" ? state.automationTrigger : null,
    automation_delay_minutes: state.kind === "automation" ? state.automationDelayMinutes : 0,
    status: resolveMessageStatus(state),
    subject_translations: compactStringTranslations(state.subjectTranslations),
    preheader_translations: compactStringTranslations(state.preheaderTranslations),
    body_html_translations: compactStringTranslations(state.bodyHtmlTranslations),
    body_json_translations: compactJsonTranslations(state.bodyJsonTranslations),
    body_mode_translations: state.bodyModeTranslations,
    created_by: options.createdBy ?? null,
    updated_at: now.toISOString(),
  };
}

/** True when a scheduling input can be parsed. */
export function isValidScheduleInput(value: string): boolean {
  if (!value) return true;
  return !Number.isNaN(new Date(value).valueOf());
}

/** ISO timestamp → `datetime-local` input value. */
export function toDateTimeLocalValue(value: string | null): string {
  return value ? new Date(value).toISOString().slice(0, 16) : "";
}
