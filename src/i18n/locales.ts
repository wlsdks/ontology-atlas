import { routing } from "./routing.ts";

export type AppLocale = (typeof routing.locales)[number];

/** Where the chosen language is kept, so `/` opens in it on the next visit; the boot script reads it before React. */
export const LOCALE_STORAGE_KEY = "ontology-atlas:locale";

type LocaleScript = "latin" | "hangul" | "han-kana";

export interface LocaleMeta {
  readonly htmlLang: string;
  readonly hreflang: string;
  readonly ogLocale: string;
  readonly intlTag: string;
  readonly script: LocaleScript;
}

export const LOCALE_META = {
  en: {
    htmlLang: "en",
    hreflang: "en",
    ogLocale: "en_US",
    intlTag: "en-US",
    script: "latin",
  },
  ko: {
    htmlLang: "ko",
    hreflang: "ko",
    ogLocale: "ko_KR",
    intlTag: "ko-KR",
    script: "hangul",
  },
  ja: {
    htmlLang: "ja",
    hreflang: "ja",
    ogLocale: "ja_JP",
    intlTag: "ja-JP",
    script: "han-kana",
  },
  zh: {
    htmlLang: "zh-Hans",
    hreflang: "zh-Hans",
    ogLocale: "zh_CN",
    intlTag: "zh-CN",
    script: "han-kana",
  },
} as const satisfies Record<AppLocale, LocaleMeta>;

/** Each language in its own words, the one name a person who reads no other on the screen can find. */
export const LOCALE_OWN_NAME = {
  en: "English",
  ko: "한국어",
  ja: "日本語",
  zh: "中文",
} as const satisfies Record<AppLocale, string>;

export const LOCALE_NAME_KEY = {
  en: "english",
  ko: "korean",
  ja: "japanese",
  zh: "chinese",
} as const satisfies Record<AppLocale, string>;

export function isAppLocale(
  value: unknown,
  locales: readonly string[] = routing.locales,
): value is AppLocale {
  return typeof value === "string" && locales.includes(value);
}

/** The language as Atlas names it; a tag it does not know reads as the default. */
export function appLocaleOf(value: string): AppLocale {
  return isAppLocale(value) ? value : routing.defaultLocale;
}

export function htmlLangOf(
  locale: string,
  meta: Readonly<Record<string, LocaleMeta>> = LOCALE_META,
): string {
  return meta[locale]?.htmlLang ?? locale;
}
