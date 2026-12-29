import { readFileSync } from "node:fs";
import path from "node:path";

import type en from "./site-words.en.json";
import { wordsOf, type CaptureLocale, type CaptureWords } from "./words";

type Reason = readonly [title: string, lead: string, more: string];
export type SiteWords = Omit<typeof en, "reasons"> & Pick<CaptureWords, "shop"> & { reasons: Reason[] };

/** What the sample shop's people and agents say in the website's pictures: its four tasks as every picture names them, and what these alone show. */
export const siteWordsOf = (locale: CaptureLocale): SiteWords => ({
  ...(JSON.parse(readFileSync(path.join(import.meta.dirname, `site-words.${locale}.json`), "utf8")) as Omit<SiteWords, "shop">),
  shop: wordsOf(locale).shop,
});
