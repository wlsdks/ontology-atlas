const SCRIPT: Readonly<Record<string, RegExp>> = {
  ko: /\p{Script=Hangul}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  zh: /\p{Script=Han}/u,
  en: /\p{Script=Latin}/u,
};

/** Whether the words hold any letter of the script `locale` is written in. */
export const holdsReadersScript = (text: string, locale: string): boolean => (SCRIPT[locale] ?? SCRIPT.en!).test(text);
