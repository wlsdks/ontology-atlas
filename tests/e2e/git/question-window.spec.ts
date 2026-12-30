import { expect, test, type Locator, type Page } from "@playwright/test";

import { branchLike, refsWith } from "../../helpers/repository-refs";
import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { waitForAnimationsDone } from "../settle";
import { actingRepository } from "./acting-repository";
import { goToPlace } from "./git-bridge";
import { manyRows, rowLike } from "./repository-answers";

/** Where a question of the Git screen stands, how much of it is seen, and that no other window changed for it. */

const at = (n: number) => String(n).padStart(40, "0");
const LONG = "docs/records/decisions/2026-12-28-download-opens-on-five-moving-openings-b78df06bdd08.md";

async function ask(page: Page, rows = manyRows(3)): Promise<Locator> {
  await actingRepository(page, {
    refs: refsWith({ head: { kind: "branch", name: "feat/here", hash: at(1) }, branches: [branchLike("feat/here", at(1), { isCurrent: true }), branchLike("main", at(20))] }),
    rows, ownName: "Me",
  });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
  await goToPlace(page, "branch:main");
  await page.getByTestId("git-place-head").getByTestId("git-switch").click();
  const question = page.getByTestId("git-switch-question");
  await waitForAnimationsDone(question);
  return question;
}

/** The ground of the layer a dialog stands on. */
const scrimOf = (dialog: Locator) => dialog.evaluate((element) => getComputedStyle(element.parentElement!).backgroundColor);

for (const [width, height] of [[1728, 1085], [1920, 1050], [1040, 720]] as const)
  test(`the question stands in the middle of the page (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const box = (await (await ask(page)).boundingBox())!;
    expect(box.width).toBe(520);
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.y + box.height / 2 - height / 2)).toBeLessThanOrEqual(0.5);
  });

test("forty files leave the question inside the smallest window, and the keyboard scrolls to the last", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const question = await ask(page, manyRows(40));
  const box = (await question.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(16);
  expect(box.y + box.height).toBeLessThanOrEqual(720 - 16);
  await expect(question.getByTestId("git-switch-go")).toBeInViewport({ ratio: 1 });
  await expect(question.getByRole("radio", { checked: true }), "the list takes no keyboard before it is asked for").toBeFocused();
  const list = question.getByTestId("git-question-files");
  await expect(list.getByRole("listitem").last()).not.toBeInViewport();
  await page.keyboard.press("Shift+Tab");
  await expect(list).toBeFocused();
  await page.keyboard.press("End");
  await expect(list.getByRole("listitem").last()).toBeInViewport({ ratio: 1 });
});

test("a few files take no stop of the keyboard, and a long name is cut inside its row", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const question = await ask(page, [rowLike("src/app.ts", LONG), rowLike("src/app.ts", "README.md")]);
  await expect(question.getByTestId("git-question-files")).not.toHaveAttribute("tabindex");
  const long = question.getByTitle(LONG).first();
  await expect(long).toContainText("b78df06bdd08.md");
  expect(await long.evaluate((row) => row.scrollWidth - row.clientWidth)).toBe(0);
  expect(await question.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
});

test("the page stays readable behind the question, and behind another window it is as dim as before", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const question = await ask(page);
  expect(await scrimOf(question)).toBe("rgba(12, 11, 10, 0.4)");
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await page.goto("/en/docs/?guides=off");
  await page.getByTestId("docs-sidebar-new-doc").click();
  expect(await scrimOf(page.getByRole("dialog"))).toBe("rgba(12, 11, 10, 0.85)");
});
