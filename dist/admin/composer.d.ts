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
export declare const createEmptyStringTranslations: (languages: ComposerLanguages) => TranslationStringMap;
export declare const createEmptyJsonTranslations: (languages: ComposerLanguages) => TranslationJsonMap;
export declare const createEmptyBodyModes: (languages: ComposerLanguages) => TranslationBodyModeMap;
export declare function createEmptyFormState(languages: ComposerLanguages, defaults?: {
    fromName?: string;
}): NewsletterFormState;
export declare function parseStringTranslations(value: unknown, languages: ComposerLanguages): TranslationStringMap;
export declare function parseJsonTranslations(value: unknown, languages: ComposerLanguages): TranslationJsonMap;
/**
 * Resolves each language's editing mode.
 *
 * A body that has HTML but no rich-text document was written before the
 * rich-text editor existed (or pasted as raw HTML); opening it in rich-text
 * mode would show an empty editor and silently discard the content on save, so
 * it is forced to `html`.
 */
export declare function parseBodyModes(value: unknown, bodyJsonTranslations: TranslationJsonMap, bodyHtmlTranslations: TranslationStringMap, languages: ComposerLanguages): TranslationBodyModeMap;
/** Drops empty languages so a partially translated message stores only what exists. */
export declare const compactStringTranslations: (value: TranslationStringMap) => Record<string, string>;
export declare const compactJsonTranslations: (value: TranslationJsonMap) => Record<string, unknown>;
export declare const hasJsonValue: (value: unknown) => boolean;
/** A language has a body when either representation carries content. */
export declare function hasBodyForLanguage(bodyHtmlTranslations: TranslationStringMap, bodyJsonTranslations: TranslationJsonMap, language: string): boolean;
/** Same fallback order the composer preview should show. */
export declare function resolvePreviewValue(values: TranslationStringMap, selectedLanguage: string, languages: ComposerLanguages): string;
export type MissingField = {
    field: "name";
} | {
    field: "subject";
    language: string;
} | {
    field: "body";
    language: string;
};
/**
 * What is still missing before a message can be sent. Returned structurally so
 * the console renders it in its own language.
 */
export declare function collectMissingFields(state: NewsletterFormState, languages: ComposerLanguages): MissingField[];
export type MessageReadiness = {
    ready: boolean;
    missing: MissingField[];
};
/**
 * Same check as `collectMissingFields`, against a stored row.
 *
 * The translation columns are typed `unknown` because a console typed off
 * generated database types sees them as a generic JSON union; parsing tolerates
 * anything.
 */
export declare function getMessageReadiness(message: {
    subject_translations?: unknown;
    body_html_translations?: unknown;
    body_json_translations?: unknown;
}, languages: ComposerLanguages): MessageReadiness;
/**
 * Status a form maps to on save.
 *
 * A campaign with no date is a draft; scheduling one is what arms the
 * dispatcher, so the date field is the publish control.
 */
export declare function resolveMessageStatus(state: NewsletterFormState): string;
export type MessagePayload = Record<string, unknown>;
/** Turns composer state into a `newsletter_messages` row. */
export declare function buildMessagePayload(state: NewsletterFormState, options?: {
    createdBy?: string | null;
    fallbackFromName?: string;
    now?: Date;
}): MessagePayload;
/** True when a scheduling input can be parsed. */
export declare function isValidScheduleInput(value: string): boolean;
/** ISO timestamp → `datetime-local` input value. */
export declare function toDateTimeLocalValue(value: string | null): string;
//# sourceMappingURL=composer.d.ts.map