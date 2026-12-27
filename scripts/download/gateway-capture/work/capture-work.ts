import type { Browser } from "@playwright/test";

import { shootReportWindow, shootReviewWindow } from "./readme-windows";
import type { Answer } from "./shop-work";
import { shootTeaching } from "./teach-pieces";
import { shootAnswer, type WorkPieces } from "./work-pieces";
import { wordsOf, type CaptureLocale } from "./words";

export interface CapturedWork {
  pieces: WorkPieces;
  /** The README's whole windows, by file name. */
  windows: Record<"work-report" | "review", Buffer>;
}

/** The sample tasks as the built app at `baseUrl` shows them; a text a picture promises and does not show ends the run. */
export async function captureWork(browser: Browser, { baseUrl, locale }: { baseUrl: string; locale: CaptureLocale }): Promise<CapturedWork> {
  const words = wordsOf(locale);
  const shot = { baseUrl, locale, words };
  const answered = (answer: Answer) => shootAnswer(browser, { baseUrl, locale, words: words.shop, answer });
  const [[waits, taught], [allowed, denied], report, review] = await Promise.all([
    answered("waits").then(async (first) => [first, await shootTeaching(browser, { baseUrl, locale, words: words.teach })] as const),
    answered("allowed").then(async (first) => [first, await answered("denied")] as const),
    shootReportWindow(browser, shot),
    shootReviewWindow(browser, shot),
  ]);
  const parts = [waits, allowed, denied, taught];
  return {
    pieces: {
      pictures: Object.assign({}, ...parts.map(({ pictures }) => pictures)),
      sizes: Object.assign({}, ...parts.map(({ sizes }) => sizes)),
      rows: { waits: waits.rows, allowed: allowed.rows, denied: denied.rows },
      answers: waits.answers!,
    },
    windows: { "work-report": report, review },
  };
}
