import { expect, test, type Locator, type Page } from "@playwright/test";

import { FIVE, monitorWorld, withSample } from "./monitor-sessions-fixture";
import { inAtlas, stoppedTaskOf, taskOf, workRowOf, workRows } from "./work-screen-fixture";
import { bridgeCalls, failOnConsoleNoise, openWorkStatus } from "./work-status-bridge";
import { FOLD_LIST, FOLD_RESULT } from "./system-keys";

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

  test("a deleted task leaves the list, and comes back whole while its row counts down", async ({ page }) => {
    const world = monitorWorld(Date.now(), [inAtlas({ ...FIVE[0]!, state: "replied" }), inAtlas({ ...FIVE[1]!, state: "working" })]);
    const tasks = [taskOf(Date.now(), inAtlas(FIVE[0]!)), taskOf(Date.now(), inAtlas(FIVE[1]!))];
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", ...WINDOW, sessions: world.sessions, tasks });
    const row = workRowOf(page, tasks[0]!.title);
    const remove = async () => {
      await row.getByRole("button").first().click({ button: "right" });
      await page.getByTestId("worktree-card-remove").click();
      const question = page.getByTestId("work-remove-ask");
      await expect(question).toContainText("commits on no other branch");
      await expectInWindow(question, "the question");
      await question.getByTestId("work-remove").click();
    };
    await remove();
    const left = page.getByTestId("work-taken-off");
    await expect(left).toContainText("Deleted");
    await expect(row).toHaveCount(0);
    await left.getByTestId("work-put-back").click();
    await expect(row).toBeVisible();
    await expect(left).toHaveCount(0);
    await expect(page.getByTestId("worktree-card"), "the card it was deleted from stays closed").toHaveCount(0);
    await remove();
    await expect(left).toContainText("Deleted");
    await expect(left).toHaveCount(0, { timeout: 15_000 });
    await expect(row).toHaveCount(0);
    expect((await bridgeCalls(page)).invoked.filter(({ command, args }) => command.includes("task_folder_let_go") && args.includes('"press"'))).toHaveLength(1);
  });

  test("a waiting task stands first with its question, a stopped one offers Continue, and nothing overlaps", async ({ page }) => {
    const nowMs = Date.now();
    const [works, asks, stopped] = withSample(FIVE.slice(0, 3).map(inAtlas), 502, { state: "waitingAnswer", question: QUESTION, subagents: [] });
    const world = monitorWorld(nowMs, [works!, asks!]);
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", ...WINDOW, sessions: world.sessions, tasks: [taskOf(nowMs, works!), taskOf(nowMs, asks!), stoppedTaskOf(nowMs, stopped!)] });
    await expect(workRows(page)).toHaveCount(3);

    await workRowOf(page, works!.name).getByRole("button").first().click();
    await expect(workRows(page).first().getByTestId("work-asked")).toHaveText(QUESTION);

    const resting = workRowOf(page, stopped!.name);
    const goOn = resting.getByTestId("work-row-continue");
    await expect(goOn).toHaveText("Continue");
    await expectInWindow(goOn, "the row's Continue");
    const words = resting.getByTestId("work-task-state").getByText("Stopped");
    expect((await boxOf(goOn)).left, "Continue covers no word of the row").toBeGreaterThanOrEqual((await boxOf(words)).right);

    await workRowOf(page, works!.name).getByRole("button").first().click();
    await expectSideBySide(page, page.getByTestId("work-task"));
    const terminal = page.getByTestId("work-agent");
    await expectInWindow(terminal, "the terminal");
    await expect(terminal.locator("canvas, .xterm-screen").first()).toBeVisible();

    await resting.getByRole("button").first().click();
    await expect(page.getByTestId("work-agent-ended")).toBeVisible();
    await expectInWindow(page.getByTestId("work-continue"), "the task's Continue");
  });

  test("Back and Forward come to the task that was open there", async ({ page }) => {
    const nowMs = Date.now();
    const [works, stopped] = FIVE.slice(0, 2).map(inAtlas);
    const world = monitorWorld(nowMs, [works!]);
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", ...WINDOW, sessions: world.sessions, tasks: [taskOf(nowMs, works!), stoppedTaskOf(nowMs, stopped!)] });
    const chosen = page.getByTestId("work-list").locator('[aria-current="true"]');
    for (const { name } of [works!, stopped!]) {
      await workRowOf(page, name).getByRole("button").first().click();
      await expect(chosen).toContainText(name);
    }
    await page.getByTestId("work-worktrees").click();
    await page.getByTestId("board-row").filter({ hasText: works!.name }).click();
    await page.getByTestId("board-enter").click();
    await expect(chosen).toContainText(works!.name);

    const isOpen = async (name: string) => {
      if (name === "the board") await expect(page.getByTestId("work-board-tab")).toHaveAttribute("aria-current", "page");
      else await expect(chosen).toContainText(name);
    };
    for (const name of ["the board", stopped!.name, works!.name]) {
      await page.goBack();
      await isOpen(name);
    }
    for (const name of [stopped!.name, "the board", works!.name]) {
      await page.goForward();
      await isOpen(name);
    }
  });

  test("one panel stands beside the agent at a time, by its button or its key", async ({ page }) => {
    const nowMs = Date.now();
    const works = inAtlas(FIVE[0]!);
    const world = monitorWorld(nowMs, [works]);
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", ...WINDOW, sessions: world.sessions, tasks: [taskOf(nowMs, works)] });
    await workRows(page).first().getByRole("button").first().click();
    await expect(page.getByTestId("work-list")).toBeVisible();
    await expect(page.getByTestId("work-result")).toHaveCount(0);
    await page.keyboard.press(FOLD_RESULT);
    await expect(page.getByTestId("work-result")).toBeVisible();
    await expect(page.getByTestId("work-list")).toHaveCount(0);
    await expectInWindow(page.getByTestId("work-result"), "the result");
    await page.getByTestId("work-panel-result").click();
    await expect(page.getByTestId("work-result")).toHaveCount(0);
    expect((await boxOf(page.getByTestId("work-agent"))).left, "the agent has the whole width").toBeLessThanOrEqual(65);
  });
});

test.describe("Work at 1440 x 900", () => {
  failOnConsoleNoise();

  test("draws the agent and the terminal of the tab beside it with graphics, and Control+B reaches the program", async ({ page }) => {
    const nowMs = Date.now();
    const works = inAtlas(FIVE[0]!);
    const world = monitorWorld(nowMs, [works]);
    const terminals = [{ id: "agent", kind: "agent" as const, isRunning: true, agent: { is: "running" as const }, told: null }, { id: "plain", kind: "shell" as const, isRunning: true, agent: null, told: null }];
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", width: 1440, height: 900, sessions: world.sessions, tasks: [taskOf(nowMs, works, { terminals })] });
    await workRows(page).first().getByRole("button").first().click();
    await expect(page.getByTestId("work-agent").locator("canvas").first()).toBeVisible();
    await page.getByTestId("work-tab").click();
    await expect(page.getByTestId("work-terminal").locator("canvas").first()).toBeVisible();
    const typed = async () => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "terminal_write");
    const before = (await typed()).length;
    await page.keyboard.press("Control+KeyB");
    await expect.poll(async () => (await typed()).length).toBe(before + 1);
    await expect(page.getByTestId("work-list")).toBeVisible();
    await page.keyboard.press(FOLD_LIST);
    await expect(page.getByTestId("work-list")).toHaveCount(0);
    expect((await typed()).length, "a panel's key is not typed").toBe(before + 1);
  });
});
