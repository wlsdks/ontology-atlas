import { expect, type Browser, type Page } from "@playwright/test";

import { done, FIXTURE_OVERVIEW, installLibraryWorkHarness, requests, say, seedFirstRunSeen, standInForJobs, stubOrganizationBridge, TEMPLATE } from "./app-fixtures";
import { appPage, settle, shoot, type Clip } from "./app-page";
import type { WorkPieces } from "./work-pieces";
import type { CaptureLocale, CaptureWords } from "./words";

const WINDOW = { width: 1180, height: 640 };
const QUESTION: Clip = { x: 438, y: 211, width: 638, height: 299 };
/** The narrowest window in which the question's fields and buttons all end inside its card. */
const NARROW_WINDOW = { width: 584, height: 720 };

/** The question with its fields and buttons, each whole, from its words to its last button. */
async function questionNarrow(page: Page, question: string): Promise<Clip> {
  const card = page.getByTestId("teach").getByRole("textbox").first().locator("xpath=ancestor::*[.//button][1]");
  const clip = await card.evaluate((element, words) => {
    const texts = [...document.querySelectorAll("p, h2, h3, h4, label, span, div")].filter((each) => each.childElementCount === 0 && each.textContent === words);
    const boxes = [texts[0]!, ...element.querySelectorAll("textarea, input, button")].filter((each) => each.checkVisibility()).map((each) => each.getBoundingClientRect());
    const field = element.querySelector("textarea")!.getBoundingClientRect();
    const end = Math.max(...boxes.map(({ right }) => right));
    if (end > field.right + 1) throw new Error(`teach-question-narrow: a part ends ${end - field.right}px past the field`);
    const top = Math.floor(Math.min(...boxes.map((box) => box.top)));
    return { x: Math.floor(field.left), y: top, width: Math.ceil(field.width), height: Math.ceil(Math.max(...boxes.map(({ bottom }) => bottom))) - top };
  }, question);
  return { x: clip.x - EDGE, y: clip.y - EDGE, width: clip.width + 2 * EDGE, height: clip.height + 2 * EDGE };
}
/** The card's own ground kept round the question. */
const EDGE = 16;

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
  const wide = await shoot(page, `teach-question.${locale}`, QUESTION, [words.about, words.question]);
  await page.setViewportSize(NARROW_WINDOW);
  await settle(page);
  const narrow = await questionNarrow(page, words.question);
  const pieces = {
    pictures: {
      "teach-question": wide,
      "teach-question-narrow": await shoot(page, `teach-question-narrow.${locale}`, narrow, [words.question]),
    },
    sizes: { "teach-question": { width: QUESTION.width, height: QUESTION.height }, "teach-question-narrow": { width: narrow.width, height: narrow.height } },
  };
  await page.context().close();
  return pieces;
}
