import { expect, type Browser } from "@playwright/test";

import { done, FIXTURE_OVERVIEW, installLibraryWorkHarness, requests, say, seedFirstRunSeen, standInForJobs, stubOrganizationBridge, TEMPLATE } from "./app-fixtures";
import { appPage, settle, shoot, type Clip } from "./app-page";
import type { WorkPieces } from "./work-pieces";
import type { CaptureLocale, CaptureWords } from "./words";

const WINDOW = { width: 1180, height: 640 };
const QUESTION: Clip = { x: 438, y: 211, width: 638, height: 299 };
const questionNarrow = (locale: CaptureLocale): Clip => ({ x: 438, y: 318, width: locale === "ko" ? 272 : 312, height: 190 });

/** A job taught to the AI, at the moment it asks what it does not know. */
export async function shootTeaching(browser: Browser, { baseUrl, locale, words }: { baseUrl: string; locale: CaptureLocale; words: CaptureWords["teach"] }): Promise<Pick<WorkPieces, "pictures" | "sizes">> {
  const page = await appPage(browser, { baseUrl, locale, scale: 4, window: WINDOW });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { files: { "organization/_template.md": TEMPLATE }, runtimeIds: ["claude-acp"] });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, {});
  await standInForJobs(page, harness);
  await page.goto(`/${locale}/?guides=off`);
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/teach\//);
  await page.getByTestId("teach").getByRole("textbox").first().fill(words.job);
  await page.getByTestId("teach-begin").click();
  await requests(page, harness).toBe(1);
  await say(page, harness, [
    { job: { name: words.name, stop: null, needs: null } },
    { questions: [{ about: words.about, question: words.question, cases: [], disagree: [] }] },
    done(1, words.letter), done(2, `[[${words.about}]]`, [words.about]), done(3, words.letter), done(4, words.letter),
  ]);
  await expect(page.getByTestId("teach-row")).toHaveCount(4);
  await page.getByTestId("teach-row").nth(1).getByRole("button").click();
  await settle(page);
  const narrow = questionNarrow(locale);
  const pieces = {
    pictures: {
      "teach-question": await shoot(page, `teach-question.${locale}`, QUESTION, [words.about, words.question]),
      "teach-question-narrow": await shoot(page, `teach-question-narrow.${locale}`, narrow, [words.question]),
    },
    sizes: { "teach-question": { width: QUESTION.width, height: QUESTION.height }, "teach-question-narrow": { width: narrow.width, height: narrow.height } },
  };
  await page.context().close();
  return pieces;
}
