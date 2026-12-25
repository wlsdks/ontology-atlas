import { expect, test, type Locator, type Page } from "@playwright/test";

import { FIVE, monitorWorld, withSample } from "./monitor-sessions-fixture";
import { inAtlas, stoppedTaskOf, taskOf, workRowOf, workRows } from "./work-screen-fixture";
import { failOnConsoleNoise, openWorkStatus } from "./work-status-bridge";

/**
 * Work in the smallest window, 1040 x 720, with the bridge stubbed: what only a drawn page can show.
 * What each row says and where each press leads are proven in `src/views/work-status/ui/work`, waits
 * under a moving hand and an Atlas conversation's request in `monitor-sessions.spec.ts`.
 */

const WINDOW = { width: 1040, height: 720 };
const QUESTION = "Should the export keep the old column order, or follow the order of the table on the screen?";

const boxOf = async (locator: Locator) => {
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { left: x, top: y, right: x + width, bottom: y + height };
};

async function expectInWindow(locator: Locator, what: string) {
  const { left, top, right, bottom } = await boxOf(locator);
  expect(left >= 0 && top >= 0 && right <= WINDOW.width && bottom <= WINDOW.height, `${what} stands inside the window: ${left} ${top} ${right} ${bottom}`).toBe(true);
}

/** The list and what stands beside it share no pixel, and neither makes the page scroll. */
async function expectSideBySide(page: Page, stage: Locator) {
  await expect(stage).toBeVisible();
  await expectInWindow(page.getByTestId("work-list"), "the list");
  await expectInWindow(stage, "what stands beside the list");
  expect((await boxOf(stage)).left).toBeGreaterThanOrEqual((await boxOf(page.getByTestId("work-list"))).right);
  const over = await page.evaluate(() => [document.documentElement, document.querySelector("main#main")!, document.querySelector("[data-testid=work-rows]")!].map((box) => box.scrollWidth - box.clientWidth));
  expect(over, "nothing passes the window, the screen or the list sideways").toEqual([0, 0, 0]);
}

test.describe("Work at 1040 x 720", () => {
  failOnConsoleNoise();

  test("a waiting task stands first with its whole question, a stopped one offers Continue, and nothing overlaps", async ({ page }) => {
    const nowMs = Date.now();
    const [works, asks, stopped] = withSample(FIVE.slice(0, 3).map(inAtlas), 502, { state: "waitingAnswer", question: QUESTION, subagents: [] });
    const world = monitorWorld(nowMs, [works!, asks!]);
    await openWorkStatus(page, world.rows, world.activity, { ...WINDOW, sessions: world.sessions, tasks: [taskOf(nowMs, works!), taskOf(nowMs, asks!), stoppedTaskOf(nowMs, stopped!)] });
    await expect(workRows(page)).toHaveCount(3);

    await page.getByTestId("work-new").click();
    const first = workRows(page).first();
    const question = first.getByTestId("running-ask-question");
    await expect(question).toHaveText(QUESTION);
    expect(await question.evaluate((words) => words.scrollHeight - words.clientHeight), "no line of the question is cut").toBeLessThanOrEqual(0);
    const answer = first.getByTestId("running-ask-answer-there");
    await expect(answer).toHaveText("Answer in its terminal");
    await expectInWindow(answer, "the Answer button");
    const box = page.getByTestId("work-box");
    await expectSideBySide(page, page.getByTestId("work-new-task"));
    await expectInWindow(box, "the box");

    const resting = workRowOf(page, stopped!.name);
    const goOn = resting.getByTestId("work-row-continue");
    await expect(goOn).toHaveText("Continue");
    await expectInWindow(goOn, "the row's Continue");
    const words = resting.getByTestId("work-task-state").getByText("Stopped");
    expect((await boxOf(goOn)).left, "Continue covers no word of the row").toBeGreaterThanOrEqual((await boxOf(words)).right);

    await workRowOf(page, works!.name).getByRole("button").first().click();
    await expectSideBySide(page, page.getByTestId("work-task"));
    const terminal = page.getByRole("tabpanel");
    await expectInWindow(terminal, "the terminal");
    await expect(terminal.locator("canvas, .xterm-screen").first()).toBeVisible();

    await resting.getByRole("button").first().click();
    await expect(page.getByTestId("work-stopped-here")).toBeVisible();
    await expectInWindow(page.getByTestId("work-continue"), "the task's Continue");
  });
});
