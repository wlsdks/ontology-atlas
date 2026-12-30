import { readFileSync } from "node:fs";
import path from "node:path";

import type { CaptureLocale } from "../work/words";
import type en from "./story-words.en.json";

export type StoryWords = typeof en;

/** What the made-up shop's people and agents say in the website's pictures, in the page's language. */
export const storyWordsOf = (locale: CaptureLocale): StoryWords =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, `story-words.${locale}.json`), "utf8")) as StoryWords;

/** The branch and the worktree the app makes of a task's sentence. */
export const branchOf = (title: string): string => title.toLowerCase().replaceAll(" ", "-");
