import { describe, expect, it } from "vitest";

import {
  htmlLangOf,
  isAppLocale,
  LOCALE_NAME_KEY,
} from "@/i18n/locales";

describe("locale registry", () => {
  it("accepts only routed locales by default", () => {
    expect(isAppLocale("en")).toBe(true);
    expect(isAppLocale("ko")).toBe(true);
    expect(isAppLocale("ja")).toBe(true);
    expect(isAppLocale("zh")).toBe(true);
    expect(isAppLocale("fr")).toBe(false);
    expect(isAppLocale(undefined)).toBe(false);
    expect(isAppLocale("EN")).toBe(false);
  });

  it("answers from an injected list alone", () => {
    expect(isAppLocale("fr", ["fr"])).toBe(true);
    expect(isAppLocale("en", ["fr"])).toBe(false);
  });

  it("maps a locale to its html lang, with zh as Simplified", () => {
    expect(htmlLangOf("ko")).toBe("ko");
    expect(htmlLangOf("ja")).toBe("ja");
    expect(htmlLangOf("zh")).toBe("zh-Hans");
    expect(htmlLangOf("xx")).toBe("xx");
  });

  it("names each locale by a message key", () => {
    expect(LOCALE_NAME_KEY).toEqual({
      en: "english",
      ko: "korean",
      ja: "japanese",
      zh: "chinese",
    });
  });
});
