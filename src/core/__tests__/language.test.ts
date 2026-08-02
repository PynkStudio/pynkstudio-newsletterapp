import { describe, expect, it } from "vitest";
import {
  buildFallbackLanguages,
  localizeValue,
  normalizeLanguage,
  parseTranslations,
  resolveTranslatedEntry,
} from "../language.js";
import { testConfig } from "./fixtures.js";

const config = testConfig();

describe("normalizeLanguage", () => {
  it("accepts supported codes and falls back to the default otherwise", () => {
    expect(normalizeLanguage(config, "EN")).toBe("en");
    expect(normalizeLanguage(config, "  fr ")).toBe("fr");
    expect(normalizeLanguage(config, "klingon")).toBe("it");
    expect(normalizeLanguage(config, null)).toBe("it");
  });
});

describe("buildFallbackLanguages", () => {
  it("orders preferred, secondary, configured hops, then defaults", () => {
    expect(buildFallbackLanguages(config, "fr", "de")).toEqual(["fr", "de", "it", "en"]);
  });

  it("de falls back to en before the global default", () => {
    expect(buildFallbackLanguages(config, "de")).toEqual(["de", "en", "it"]);
  });

  it("never repeats a language", () => {
    const chain = buildFallbackLanguages(config, "it", "it");
    expect(chain).toEqual([...new Set(chain)]);
  });
});

describe("resolveTranslatedEntry", () => {
  it("reports the language it actually resolved, not the one requested", () => {
    const entry = resolveTranslatedEntry(config, { it: "Ciao", en: "Hi" }, "fr");

    expect(entry).toEqual({ value: "Ciao", language: "it" });
  });

  it("skips blank translations", () => {
    const entry = resolveTranslatedEntry(config, { it: "   ", en: "Hi" }, "it");

    expect(entry).toEqual({ value: "Hi", language: "en" });
  });

  it("falls back to any non-empty translation so a single-language message still sends", () => {
    const entry = resolveTranslatedEntry(config, { pl: "Czesc" }, "en");

    expect(entry).toEqual({ value: "Czesc", language: "pl" });
  });

  it("returns an empty value when nothing is authored", () => {
    expect(resolveTranslatedEntry(config, null, "en")).toEqual({ value: "", language: "en" });
    expect(resolveTranslatedEntry(config, { it: "  " }, "en")).toEqual({
      value: "",
      language: "en",
    });
  });
});

describe("parseTranslations", () => {
  it("keeps only string entries", () => {
    expect(parseTranslations({ it: "a", en: 3, fr: null })).toEqual({ it: "a" });
    expect(parseTranslations(["a"])).toEqual({});
    expect(parseTranslations(null)).toEqual({});
  });
});

describe("localizeValue", () => {
  it("uses the same fallback chain as translated columns", () => {
    expect(localizeValue(config, "en", { it: "Titolo", en: "Title" })).toBe("Title");
    expect(localizeValue(config, "fr", { it: "Titolo", en: "Title" })).toBe("Titolo");
    expect(localizeValue(config, "en", { it: null, en: null }, "Untitled")).toBe("Untitled");
  });
});
