import { expect, test } from "@playwright/test";

import { gitActs, installGitBridge, openGit, openOntology } from "../git/git-bridge";
import { answerRepository, changesWith, rowLike } from "../git/repository-answers";
import { waitFrames } from "../settle";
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
    await expectPressable(page.getByTestId("git-fetch").or(page.getByTestId("git-sync-menu")).filter({ visible: true }));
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
      const scrolled = () => lines.evaluate((pane) => pane.scrollTop);
      await lines.hover();
      await page.mouse.wheel(0, 700);
      // Files above the place take their real height as they are drawn, which moves it for some frames.
      await expect.poll(async () => {
        const before = await scrolled();
        await waitFrames(page, 10);
        return before > 700 && (await scrolled()) === before;
      }).toBe(true);
      const read = await scrolled();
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
  await openOntology(page);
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

/** What waits on both sides, in the two languages whose words are the longest and the shortest. */
const WAITS = { status: { branch: BRANCH, ahead: 3, behind: 2 }, fetchedMinutesAgo: 5 };
const REMOTE = {
  en: { button: "Remote, 2 commits to pull, 3 unpushed commits", pull: "2 commits to pull", push: "3 unpushed commits", pullFirst: "Pull first, then you can push." },
  ko: { button: "원격 저장소, Pull할 커밋 2개, Push 안 한 커밋 3개", pull: "Pull할 커밋 2개", push: "Push 안 한 커밋 3개", pullFirst: "Push는 Pull한 다음에 돼요." },
} as const;

for (const locale of ["en", "ko"] as const)
  for (const endRoom of [0, 88])
    test(`with commits on both sides the title bar keeps Pull and Push behind one button (${locale}, ${endRoom} free at its end)`, async ({ page }) => {
      const words = REMOTE[locale];
      await installGitBridge(page, { ...WAITS, pull: { answer: { updated: true, message: null, guidance: null }, then: { behind: 0 } } });
      await answerRepository(page, { changes: [changesWith(FILES)] });
      await openGit(page);
      if (locale === "ko") {
        await page.goto(page.url().replace("/en/", "/ko/"));
        await expect(page.getByTestId("git-bar")).toBeVisible({ timeout: 60_000 });
      }
      const menu = page.getByTestId("git-sync-menu");

      // The page of the smallest window without the panel still shows the three.
      await narrowPageTo(page, 976, undefined, endRoom);
      await expect(menu).toBeHidden();
      // Push waits for Pull here, so only its place is asked.
      await expect(page.getByTestId("git-push")).toBeInViewport({ ratio: 0.99 });
      await expectPressable(page.getByTestId("git-pull"));
      expect(await pastThePage(page)).toEqual([]);

      await narrowPageTo(page, NARROWEST_PAGE, undefined, endRoom);
      await expect(page.getByTestId("git-push")).toBeHidden();
      await expectPressable(menu);
      await expect(menu).toHaveAccessibleName(words.button);
      await expect(menu).toHaveText(/^2\s*3$/);
      const bar = (await page.locator("[data-page-header-bar]").boundingBox())!;
      const end = (await menu.boundingBox())!;
      expect(end.x + end.width).toBeLessThanOrEqual(bar.x + bar.width - Math.max(endRoom, 20));
      const branch = page.getByTestId("git-branch");
      await expect(branch).toBeInViewport({ ratio: 1 });
      expect(await branch.locator("[data-name-end]").evaluate((kept) => kept.getBoundingClientRect().right - kept.closest("[data-testid=git-branch]")!.getBoundingClientRect().right), "the end of the branch's name is whole").toBeLessThanOrEqual(1);
      expect(await pastThePage(page)).toEqual([]);

      await menu.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("git-menu-fetch")).toBeFocused();
      await expect(page.getByTestId("git-menu-pull")).toContainText(words.pull);
      await expect(page.getByTestId("git-menu-push")).toContainText(words.push);
      await expect(page.getByTestId("git-menu-push")).toContainText(words.pullFirst);
      expect(await pastThePage(page)).toEqual([]);
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("git-answer"), "the reason stands whole on its own line").toHaveText(words.pullFirst);
      await expect(menu).toBeFocused();
      expect(await gitActs(page)).toEqual([]);
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect.poll(() => gitActs(page)).toEqual(["git_pull"]);
      await expect(menu).not.toHaveAccessibleName(new RegExp(words.pull));

      await giveRoomBack(page);
      await expect(menu).toBeHidden();
      // Push waits for Pull here, so only its place is asked.
      await expect(page.getByTestId("git-push")).toBeInViewport({ ratio: 0.99 });
      await expectPressable(page.getByTestId("git-pull"));
    });

test("nothing in a narrow title bar is cut while a merge is not finished", async ({ page }) => {
  await installGitBridge(page, { status: { branch: BRANCH, ahead: 3, behind: 2, operation: "merge" } });
  await answerRepository(page, { changes: [changesWith(FILES)] });
  await openGit(page);
  await narrowPageTo(page, NARROWEST_PAGE);
  await expect(page.locator('[data-fact="stopped"]')).toBeInViewport({ ratio: 0.99 });
  await expectPressable(page.getByTestId("git-sync-menu"));
  expect(await pastThePage(page)).toEqual([]);
});
