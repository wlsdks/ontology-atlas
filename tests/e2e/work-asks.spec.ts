import { expect, test, type Page } from "@playwright/test";

import { askOf, openAsking, tapOnFocus } from "./work-asks-fixture";
import { answersEnd, askNow, askWent, bridgeCalls, failOnConsoleNoise } from "./work-status-bridge";
import { FOLD_RESULT, LEAVE_TERMINAL } from "./system-keys";

/**
 * What an agent asks, over the top of its terminal, with the app's answers stubbed: where it stands, who has the
 * keyboard, and that the terminal under it keeps its size and every key. How an answer reaches Claude Code is proven
 * in Rust, and what each press sends in `widgets/work-monitor/ui/ask/TaskAnswer.test.tsx`.
 */

const WINDOWS = [{ width: 1512, height: 900 }, { width: 1040, height: 720 }];
/** A row of the terminal, and a line of the asked text beside it. */
const ROW = 20;
/** What the card's ground hides of the terminal's next row. */
const OVER_THE_ROW = 2;
/** Over the first line of the asked text. */
const CODE_SPACE = 8;
const card = (page: Page) => page.getByTestId("work-ask");
const terminal = (page: Page) => page.getByTestId("work-agent").locator("textarea.xterm-helper-textarea");
const calls = async (page: Page, command: string) => (await bridgeCalls(page)).invoked.filter((each) => each.command === command);
const typed = async (page: Page) => (await calls(page, "terminal_write")).map(({ args }) => (JSON.parse(args) as { text: string }).text).join("");
const answers = async (page: Page) => (await bridgeCalls(page)).answers;
const stood = (page: Page) => page.waitForTimeout(600); // measurement window: the guard is that time itself
const boxOf = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

for (const { width, height } of WINDOWS) {
  test.describe(`a request at ${width} x ${height}`, () => {
    failOnConsoleNoise();

    test("comes over the terminal without moving it or its keyboard, and one press answers it", async ({ page }) => {
      await openAsking(page, { width, height, asks: [] });
      await terminal(page).focus();
      const resizes = (await calls(page, "terminal_resize")).length;
      await askNow(page, askOf("command"));
      await expect(card(page)).toBeVisible();
      await expect(terminal(page), "a request takes no keyboard").toBeFocused();
      const [stage, section] = [await boxOf(page, "work-agent"), (await card(page).locator("section").boundingBox())!];
      expect([section.x, section.y, section.width]).toEqual([stage.x, stage.y, stage.width]);
      expect(section.height % ROW, "whole rows of the terminal").toBe(OVER_THE_ROW);

      await page.getByTestId("work-ask-allow").click();
      expect(await answers(page), "too early to be read").toEqual([]);
      await stood(page);
      await page.getByTestId("work-ask-allow").click();
      await expect(page.getByTestId("work-ask-said")).toContainText("Allowed once");
      expect(await answers(page)).toEqual([{ ask: "ask-command", answer: { kind: "allow-once" } }]);
      await expect(terminal(page)).toBeFocused();
      await expect(card(page)).toHaveCount(0);
      expect((await calls(page, "terminal_resize")).length).toBe(resizes);
      expect(await typed(page)).toBe("");
    });

    test("leaves ten rows of the terminal under the longest request, cut on a whole line", async ({ page }) => {
      await openAsking(page, { width, height, asks: [askOf("long")] });
      const [stage, section, text] = [await boxOf(page, "work-agent"), (await card(page).locator("section").boundingBox())!, await boxOf(page, "work-ask-text")];
      expect(stage.y + stage.height - (section.y + section.height)).toBeGreaterThanOrEqual(180);
      expect(text.height % ROW).toBe(CODE_SPACE);
      await expect(page.getByTestId("work-ask-below")).toContainText("more lines below");
      await page.getByTestId("work-ask-text").evaluate((box) => box.scrollTo(0, box.scrollHeight));
      await expect(page.getByTestId("work-ask-below")).toBeHidden();
    });

    test("keeps the end of a young session in sight", async ({ page }) => {
      await openAsking(page, { width, height, asks: [askOf("choice")], isYoung: true });
      const section = (await card(page).locator("section").boundingBox())!;
      // What it said before may go under the card: two rows of words and an empty one. The question under them may not.
      const question = async () => (await page.getByTestId("work-agent").locator(".xterm-screen").boundingBox())!.y + 3 * ROW;
      await expect.poll(question).toBeGreaterThan(section.y + section.height - 1);
    });

    test("is reached and left by the keyboard, and what is written in it is not typed in the terminal", async ({ page }) => {
      await openAsking(page, { width, height, asks: [askOf("command")] });
      await terminal(page).focus();
      await page.keyboard.press(LEAVE_TERMINAL);
      await expect(page.getByTestId("work-ask-title")).toBeFocused();
      await page.getByTestId("work-ask-reason").focus();
      await page.keyboard.type("Use Chromium");
      await page.keyboard.press("Escape");
      await expect(terminal(page)).toBeFocused();
      await expect(page.getByTestId("work-ask-reason"), "Escape answers and clears nothing").toHaveValue("Use Chromium");
      expect(await answers(page)).toEqual([]);
      expect(await typed(page)).toBe("");
      await stood(page);
      await page.getByTestId("work-ask-reason").press("Enter");
      await expect.poll(() => answers(page)).toEqual([{ ask: "ask-command", answer: { kind: "refuse", reason: "Use Chromium" } }]);
      await expect(terminal(page)).toBeFocused();
    });

    test("gives its place to an open file, takes it back on Show, and returns it once answered", async ({ page }) => {
      await openAsking(page, { width, height, asks: [] });
      if ((await page.getByTestId("work-result").count()) === 0) await page.keyboard.press(FOLD_RESULT);
      await page.locator('[data-testid="work-file"][data-path="src/total.mjs"]').getByRole("button").first().click();
      const file = page.getByTestId("work-open-file");
      await expect(file).toBeVisible();
      const [stage] = [await boxOf(page, "work-agent")];
      await askNow(page, askOf("command"));
      await expect(page.getByTestId("work-ask-folded")).toBeVisible();
      expect(await file.boundingBox()).toMatchObject({ y: stage.y + 36 });
      await page.getByTestId("work-ask-show").click();
      await expect(file).toHaveCount(0);
      await expect(page.getByTestId("work-ask-title")).toBeFocused();
      await stood(page);
      await page.getByTestId("work-ask-deny").click();
      await expect(page.getByTestId("work-ask-said")).toBeVisible();
      await expect(file).toBeVisible();
      expect(await file.boundingBox(), "with what was answered still said").toMatchObject({ y: stage.y });
      await expect(page.getByTestId("work-ask-said")).toHaveCount(0);
      expect(await file.boundingBox(), "once it is said no more").toMatchObject({ y: stage.y });
    });
  });
}

test.describe("a request", () => {
  failOnConsoleNoise();

  test("gives the agent no second tap of the key that answered, nor one still held, and every later press", async ({ page }) => {
    await openAsking(page, { ...WINDOWS[0]!, asks: [askOf("command")] });
    await stood(page);
    await page.getByTestId("work-ask-reason").fill("Use Chromium 2");
    await tapOnFocus(terminal(page), { Enter: 13, Escape: 27 });
    await page.keyboard.down("2");
    await page.getByTestId("work-ask-reason").press("Enter");
    await expect(terminal(page)).toBeFocused();
    await page.keyboard.down("2");
    await stood(page);
    await page.keyboard.up("2");
    expect(await typed(page)).toBe("");
    await page.keyboard.press("2");
    await page.keyboard.press("Enter");
    await expect.poll(() => typed(page)).toBe("2\r");
  });

  test("keeps half-written words over another screen, and says so when it went on in the terminal", async ({ page }) => {
    await openAsking(page, { ...WINDOWS[0]!, asks: [askOf("command")] });
    await page.getByTestId("work-ask-reason").fill("Use Chromium");
    await page.getByRole("link", { name: "Wiki" }).click();
    await expect(card(page)).toHaveCount(0);
    await page.goBack();
    await expect(page.getByTestId("work-ask-reason")).toHaveValue("Use Chromium");
    await askWent(page, "ask-command");
    await expect(page.getByTestId("work-ask-late")).toContainText("Nothing was sent from here");
    await expect(page.getByTestId("work-ask-copy")).toBeVisible();
    await page.getByTestId("work-ask-close").click();
    await expect(card(page)).toHaveCount(0);
  });

  test("answers each of several by its own press", async ({ page }) => {
    await openAsking(page, { ...WINDOWS[0]!, asks: [askOf("tool"), askOf("edit")] });
    await expect(page.getByTestId("work-ask-page")).toContainText("1 of 2");
    await page.getByTestId("work-ask-next").click();
    await expect(page.getByTestId("work-ask-title")).toContainText("src/total.mjs");
    await stood(page);
    await page.getByTestId("work-ask-allow").click();
    await expect(page.getByTestId("work-ask-text")).toContainText("mcp__tickets__create_ticket");
    expect(await answers(page)).toEqual([{ ask: "ask-edit", answer: { kind: "allow-once" } }]);
  });

  test("stays with its words when the answer did not go through", async ({ page }) => {
    await openAsking(page, { ...WINDOWS[0]!, asks: [askOf("command")] });
    await answersEnd(page, "failed");
    await page.getByTestId("work-ask-reason").fill("Use Chromium");
    await stood(page);
    await page.getByTestId("work-ask-deny").click();
    await expect(page.getByTestId("work-ask-failed")).toBeVisible();
    await expect(page.getByTestId("work-ask-reason")).toHaveValue("Use Chromium");
  });
});
