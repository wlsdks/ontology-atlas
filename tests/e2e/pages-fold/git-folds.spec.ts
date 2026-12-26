import { expect, test } from "@playwright/test";

import { installGitBridge, openGit, openOntologyTab } from "../git/git-bridge";
import { answerRepository, changesWith, rowLike } from "../git/repository-answers";
import { expectPressable, giveRoomBack, narrowPageTo, NARROWEST_PAGE, pastThePage } from "./narrow-page";

/** Git beside the agent's panel: the lines, the commit and the branch stay; the list of files is one press away and comes back as it was left. */

const BRANCH = "feat/charge-in-two-steps-again";
const FILES = Array.from({ length: 47 }, (_, at) => rowLike("src/app.ts", `src/part-${Math.floor(at / 6)}/file-${String(at).padStart(2, "0")}.ts`));

for (const [width, window] of [[NARROWEST_PAGE, { width: 1040, height: 720 }], [696, { width: 1280, height: 800 }]] as const) {
  test(`a page of ${width} keeps the commit, the lines and the branch, and its list comes back as it was left`, async ({ page }) => {
    await installGitBridge(page, { status: { branch: BRANCH, ahead: 0 } });
    await answerRepository(page, { changes: [changesWith(FILES)] });
    await openGit(page);
    const files = page.getByTestId("git-column");
    const lines = page.getByTestId("git-lines");
    const commit = page.getByTestId("git-commit");
    const list = page.getByTestId("page-list-button");
    await expect(files).toBeVisible();
    await expect(list).toBeHidden();

    await narrowPageTo(page, width, window);
    await expect(files).toBeHidden();
    await expect(lines).toBeInViewport();
    await expect(page.getByTestId("git-branch")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("git-branch")).toContainText("-two-steps-again".slice(-10));
    await expectPressable(commit);
    await expectPressable(page.getByTestId("git-fetch"));
    await expect(list).toHaveText("Files47");
    await expect(list).toHaveAccessibleName("Files 47, Show the list and keep the chat open");
    expect(await pastThePage(page)).toEqual([]);
    const row = (await page.getByTestId("git-commit-place").boundingBox())!;
    expect(row.height, "title and commit on one row").toBeLessThanOrEqual(57);

    await test.step("a press on a file brings its lines", async () => {
      await page.getByTestId("git-commit-title").fill("Charge in two steps");
      await list.click();
      await expect(lines).toBeHidden();
      await expect(list).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("git-commit-title")).toHaveValue("Charge in two steps");
      await page.getByText("Commit and push").click();
      await page.getByRole("checkbox", { name: "src/part-0/file-02.ts" }).click();
      await page.locator('[data-path="src/part-0/file-03.ts"] [data-row-index]').click();
      await expect(files).toBeHidden();
      await expect(lines.locator('[data-pane-file="src/part-0/file-03.ts"] h3')).toBeInViewport();
      await expect.poll(async () => Math.round((await lines.locator('[data-pane-file="src/part-0/file-03.ts"]').boundingBox())!.y - (await lines.boundingBox())!.y)).toBe(0);
      await expect(list, "the focus stays on the page").toBeFocused();
      await expect(commit).toHaveText("Commit 46 files and push");
      await expectPressable(commit);
    });

    await test.step("the list is where it was left, with its choice and its ticks", async () => {
      await list.click();
      await files.evaluate((column) => column.scrollTo({ top: 300 }));
      await expect.poll(() => files.evaluate((column) => column.scrollTop)).toBe(300);
      await list.click();
      await expect(files).toBeHidden();
      await list.click();
      await expect.poll(() => files.evaluate((column) => column.scrollTop)).toBe(300);
      await files.evaluate((column) => column.scrollTo({ top: 0 }));
      await expect(page.getByRole("checkbox", { name: "src/part-0/file-02.ts" })).not.toBeChecked();
      const chosen = page.locator('[data-path="src/part-0/file-03.ts"] [data-row-index]');
      await expect(chosen).toHaveAttribute("aria-current", "true");
      await chosen.focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.locator('[data-path="src/part-0/file-04.ts"] [data-row-index]')).toHaveAttribute("aria-current", "true");
      await expect(files, "the arrow keys choose and stay in the list").toBeVisible();
      await page.keyboard.press("Enter");
      await expect(lines.locator('[data-pane-file="src/part-0/file-04.ts"] h3')).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-path="src/part-0/file-04.ts"] [data-row-index]')).toBeFocused();
    });

    await test.step("the lines are where they were left too", async () => {
      await expect(files).toBeVisible();
      await list.click();
      await lines.hover();
      await page.mouse.wheel(0, 700);
      await expect.poll(() => lines.evaluate((pane) => pane.scrollTop)).toBeGreaterThan(700);
      await page.waitForTimeout(300);
      const read = await lines.evaluate((pane) => pane.scrollTop);
      await list.click();
      await expect(lines).toBeHidden();
      await list.click();
      await expect.poll(async () => Math.abs((await lines.evaluate((pane) => pane.scrollTop)) - read)).toBeLessThan(2);
    });

    await giveRoomBack(page);
    await expect(files).toBeVisible();
    await expect(lines).toBeVisible();
    await expect(list).toBeHidden();
  });
}

test("the ontology's timeline folds the same way", async ({ page }) => {
  await installGitBridge(page, { status: { branch: BRANCH, ahead: 0 } });
  await answerRepository(page, { changes: [changesWith(FILES)] });
  await openGit(page);
  await openOntologyTab(page);
  await narrowPageTo(page, NARROWEST_PAGE);
  const steps = page.getByTestId("atlas-git-steps");
  const reader = page.getByTestId("atlas-git-evidence");
  const list = page.getByTestId("page-list-button");
  await expect(steps).toBeHidden();
  await expect(reader).toBeInViewport();
  await expect(list).toContainText("Commits");
  expect(await pastThePage(page)).toEqual([]);
  await list.click();
  await expect(reader).toBeHidden();
  await steps.locator("[data-row-index]").last().click();
  await expect(reader).toBeVisible();
  await expect(steps).toBeHidden();
});
