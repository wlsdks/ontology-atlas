import { readFileSync } from "node:fs";
import path from "node:path";

import type en from "./site-words.en.json";

export type SiteLocale = "en" | "ko";
type Reason = readonly [title: string, lead: string, more: string];
export type SiteWords = Omit<typeof en, "reasons"> & { reasons: Reason[] };

/** What the sample shop's people and agents say in the website's pictures, in the page's language. */
export const siteWordsOf = (locale: SiteLocale): SiteWords =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, `site-words.${locale}.json`), "utf8")) as SiteWords;
