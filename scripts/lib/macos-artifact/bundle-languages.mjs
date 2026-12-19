import { readFileSync } from "node:fs";
import path from "node:path";

import { LOCALE_META } from "../../../src/i18n/locales.ts";

/** The languages Atlas is written in, as macOS names them (`zh-Hans`). */
export const APP_LANGUAGES = Object.values(LOCALE_META).map((locale) => locale.htmlLang);

/** The languages an `Info.plist` declares (`CFBundleLocalizations`), or an empty list. */
export function declaredLanguages(infoPlistText) {
  const list = /<key>CFBundleLocalizations<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(infoPlistText)?.[1] ?? "";
  return [...list.matchAll(/<string>([^<]*)<\/string>/g)].map((match) => match[1]);
}

/**
 * Why macOS would draw its own menus and panels in the wrong language for this built app, or `null`.
 * Read from the bundle's own `Info.plist`, which the bundler writes by merging `src-tauri/Info.plist`
 * into its own, as XML text.
 */
export function bundleLanguageFailure(appPath, languages = APP_LANGUAGES) {
  const declared = declaredLanguages(readFileSync(path.join(appPath, "Contents", "Info.plist"), "utf8"));
  const missing = languages.filter((language) => !declared.includes(language));
  const unknown = declared.filter((language) => !languages.includes(language));
  if (missing.length === 0 && unknown.length === 0) return null;
  return (
    `${path.basename(appPath)} declares the languages [${declared.join(", ")}] to macOS; the app is written in ` +
    `[${languages.join(", ")}], so macOS draws its own menus and file panels in another language ` +
    "(CFBundleLocalizations in src-tauri/Info.plist)"
  );
}
