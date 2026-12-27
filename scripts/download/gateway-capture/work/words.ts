import { readFileSync } from "node:fs";
import path from "node:path";

import type en from "./words.en.json";

export type CaptureWords = typeof en;
export type CaptureLocale = "en" | "ko";

/** What the sample people and agents say in the pictures, in the page's language. */
export const wordsOf = (locale: CaptureLocale): CaptureWords =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, `words.${locale}.json`), "utf8")) as CaptureWords;
