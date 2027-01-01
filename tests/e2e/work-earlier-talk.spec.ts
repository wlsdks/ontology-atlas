import { expect, test, type Page } from "@playwright/test";

import type { TalkLine, TalkView } from "../../src/shared/contract/task-asks";

import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { changesOf, fileIn, LONG, rowOf, textOf } from "./work-file-fixture";
import { LEAVE_TERMINAL } from "./system-keys";
import { inAtlas, stoppedTaskOf, workRows } from "./work-screen-fixture";
import { failOnConsoleNoise, openWorkStatus } from "./work-status-bridge";
import { answeredTalk, SAID, STEP_DETAILS, type TalkLocale } from "./work-talk-fixture";

/** What was said in a task that no agent runs, with the app's answers stubbed. Which task shows it is proven in `earlier-talk.test.tsx`. */

failOnConsoleNoise();

/** An afternoon's work: the same talk several times over, each with its own turns. */
function longTalk(locale: TalkLocale): TalkView {
  const one = answeredTalk(locale);
  const parts = Array.from({ length: 4 }, (_, at) => ({
    turns: one.turns.map((turn) => ({ ...turn, id: `${turn.id}-${at}` })),
    lines: one.lines.map((line): TalkLine => ({ ...line, id: `${line.id}-${at}`, turn: line.turn && `${line.turn}-${at}` })),
  }));
  return { ...one, stands: "ended", turns: parts.flatMap(({ turns }) => turns), lines: parts.flatMap(({ lines }) => lines) };
}

async function openEarlier(page: Page, { width = 1385, height = 868, locale = "en" }: { width?: number; height?: number; locale?: TalkLocale } = {}) {
  const nowMs = Date.now();
  const sample = inAtlas({ ...FIVE[1]!, branch: "fix/free-shipping", name: SAID[locale].name, subagents: [] });
  const world = monitorWorld(nowMs, [inAtlas(FIVE[0]!)]);
  const task = stoppedTaskOf(nowMs, sample);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", width, height, locale, sessions: world.sessions, tasks: [{ ...task, fromEarlierRun: "agentOpened" }], talks: { "earlier-1": longTalk(locale) }, earlierTalks: { [task.id]: "earlier-1" }, talkSteps: STEP_DETAILS, changes: changesOf(task.id, [fileIn("src/total.mjs", LONG)]), files: { "src/total.mjs": textOf(LONG) } });
  await workRows(page).filter({ hasText: SAID[locale].name }).getByRole("button").first().click();
  await expect(page.getByTestId("work-earlier-talk")).toBeVisible();
}

for (const width of [1385, 1040]) {
  test(`opens the earlier conversation at its end, with Continue under it, at ${width}`, async ({ page }) => {
    await openEarlier(page, { width });
    const scroller = page.getByTestId("talk-scroller");
    await expect(scroller).toContainText(SAID.en.second);
    await expect.poll(() => scroller.evaluate((box) => Math.round(box.scrollHeight - box.clientHeight - box.scrollTop))).toBeLessThanOrEqual(1);
    expect(await scroller.evaluate((box) => box.scrollHeight / box.clientHeight)).toBeGreaterThan(2);
    const [words, row] = [(await scroller.boundingBox())!, (await page.getByTestId("talk-box").boundingBox())!];
    expect(row.y).toBeGreaterThanOrEqual(words.y + words.height - 1);
    await expect(page.getByTestId("work-continue")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("work-branch")).toBeInViewport({ ratio: 1 });
  });
}

test("goes to the changes by key from a half-written message, and Escape goes back to it", async ({ page }) => {
  await openEarlier(page);
  const field = page.getByTestId("talk-box").getByRole("textbox");
  await field.fill("And the");
  await page.keyboard.press(LEAVE_TERMINAL);
  await expect(page.getByTestId("work-file-text")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await page.keyboard.type(" tests");
  await expect(field).toHaveValue("And the tests");
});

for (const height of [868, 720]) {
  test(`keeps the whole message box in sight under a long open file, also once it has grown, at ${height}`, async ({ page }) => {
    await openEarlier(page, { height });
    await rowOf(page, "src/total.mjs").click();
    await expect(page.getByTestId("work-open-file")).toBeVisible();
    const [box, goOn] = [page.getByTestId("talk-box"), page.getByTestId("work-continue")];
    await expect(box).toBeInViewport({ ratio: 1 });
    await expect(goOn).toBeInViewport({ ratio: 1 });
    await box.getByRole("textbox").fill(Array.from({ length: 12 }, (_, at) => `line ${at + 1}`).join("\n"));
    await expect(box).toBeInViewport({ ratio: 1 });
    await expect(goOn).toBeInViewport({ ratio: 1 });
    const [words, file] = [(await page.getByTestId("talk-scroller").boundingBox())!, (await page.getByTestId("work-file-text").boundingBox())!];
    expect(words.height, "some of the conversation stays").toBeGreaterThan(100);
    expect(file.height, "and four lines of the file").toBeGreaterThanOrEqual(80);
  });
}
