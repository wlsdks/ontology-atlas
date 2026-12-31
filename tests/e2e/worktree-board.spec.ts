import { expect, test, type Page } from "@playwright/test";

import { bridgeCalls, failOnConsoleNoise } from "./work-status-bridge";
import { openBoard, PUSH, SHARED_FILE } from "./worktree-board-fixture";

/** The board of worktrees with twenty of them; how its lines are judged is in `src/views/work-status/model/board/`. */

const rowOf = (page: Page, name: string) => page.getByTestId("board-row").filter({ hasText: name });
const panel = (page: Page) => page.getByTestId("board-panel");
const title = (page: Page) => panel(page).getByRole("heading", { level: 2 });

test.describe("The board of worktrees", () => {
  failOnConsoleNoise();

  test("opens on who waits longest, and answers in place", async ({ page }) => {
    await openBoard(page, { locale: "ko" });
    await expect(title(page)).toHaveText("Git 화면 둥근 영역");
    await expect(panel(page).getByTestId("board-ask")).toContainText(PUSH);
    await expect(panel(page).locator('[data-step="push"]')).toHaveAttribute("data-stands", "now");
    // measurement window: an answer that has just come to stand takes no press for 500 ms.
    await page.waitForTimeout(600);
    await panel(page).getByTestId("work-ask-allow").click();
    await expect(panel(page).getByTestId("work-ask-allow")).toHaveCount(0);
    expect((await bridgeCalls(page)).answers).toMatchObject([{ ask: "ask-push", answer: { kind: "allow-once" } }]);
    await expect(title(page), "an answered one stays open").toHaveText("Git 화면 둥근 영역");
    await expect(rowOf(page, "Git 화면 둥근 영역"), "the arrows go on from it").toBeFocused();
  });

  test("names two that write one file, and leads from one to the other", async ({ page }) => {
    await openBoard(page, { locale: "ko" });
    // Once the hand is among the rows none of them moves, so they stand in their order first.
    await expect(rowOf(page, "프로젝트 목록 구분")).toHaveAttribute("data-now", "meets");
    await rowOf(page, "프로젝트 목록 구분").click();
    const meeting = panel(page).getByTestId("board-meeting");
    await expect(meeting).toContainText(SHARED_FILE);
    await meeting.getByTestId("board-meeting-go").click();
    await expect(title(page)).toHaveText("워크트리 카드 다듬기");
    await expect(rowOf(page, "워크트리 카드 다듬기")).toHaveAttribute("aria-current", "true");
  });

  test("lays two changes of one file beside each other, and gives the keyboard back", async ({ page }) => {
    await openBoard(page, { locale: "ko" });
    await expect(rowOf(page, "프로젝트 목록 구분")).toHaveAttribute("data-now", "meets");
    await rowOf(page, "프로젝트 목록 구분").click();
    await panel(page).getByTestId("board-meeting-compare").click();
    const compare = page.getByTestId("board-compare");
    await expect(compare.getByTestId("compare-says")).toHaveAttribute("data-says", "same");
    await expect(compare.getByTestId("compare-both").locator('[data-change="added"]')).toHaveCount(2);
    await expect(compare.getByTestId("compare-alone").locator('[data-change="added"]')).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(compare).toHaveCount(0);
    await expect(panel(page).getByTestId("board-meeting-compare"), "Escape closes the comparison, not the board").toBeFocused();
    await panel(page).getByTestId("board-meeting-compare").click();
    await expect(compare).toBeVisible();
    await rowOf(page, "커밋 그래프 빠르게").click();
    await expect(title(page), "another line shows itself").toHaveText("커밋 그래프 빠르게");
  });

  test("still warns of one file and compares it once one of the two finished", async ({ page }) => {
    await openBoard(page, { locale: "ko", finished: [604] });
    const finished = rowOf(page, "프로젝트 목록 구분");
    await expect(finished).toHaveAttribute("data-now", "left");
    await expect(rowOf(page, "워크트리 카드 다듬기")).toHaveAttribute("data-now", "meets");
    await finished.click();
    await expect(panel(page).getByTestId("board-meeting")).toContainText("워크트리 카드 다듬기");
    await panel(page).getByTestId("board-meeting-compare").click();
    await expect(page.getByTestId("board-compare").getByTestId("compare-says")).toHaveAttribute("data-says", "same");
  });

  test("tells whom a session wrote with, and marks those in the list", async ({ page }) => {
    await openBoard(page, { locale: "ko" });
    await expect(page.getByTestId("board-talks-mark"), "nobody wrote with the first").toHaveCount(0);
    await expect(rowOf(page, "프로젝트 목록 구분")).toHaveAttribute("data-now", "meets");
    await rowOf(page, "프로젝트 목록 구분").click();
    await expect(page.getByTestId("board-talks-mark")).toHaveCount(3);
    const talks = panel(page).getByTestId("board-talk");
    await expect(talks).toHaveCount(3);
    await expect(talks.first()).toContainText("보냄 3번 · 받음 2번");
    await talks.first().click();
    await expect(title(page)).toHaveText("워크트리 카드 다듬기");
    await expect(panel(page).getByTestId("board-talk")).toHaveCount(1);
  });

  test("walks its rows by the arrows, and enters the terminal and comes back to the same row", async ({ page }) => {
    await openBoard(page, { locale: "ko" });
    // Once the hand is among the rows none of them moves, so they stand in their order first.
    await expect(rowOf(page, "프로젝트 목록 구분")).toHaveAttribute("data-now", "meets");
    await rowOf(page, "프로젝트 목록 구분").click();
    await page.keyboard.press("ArrowDown");
    await expect(rowOf(page, "워크트리 카드 다듬기")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(title(page)).toHaveText("프로젝트 목록 구분");
    await panel(page).getByTestId("board-enter").click();
    await expect(page.getByTestId("work-agent")).toBeVisible();
    await page.getByTestId("work-board-tab").click();
    await expect(title(page)).toHaveText("프로젝트 목록 구분");
  });
});
