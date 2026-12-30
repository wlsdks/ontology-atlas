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
