import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { goToPlace, openOntology } from "./git-bridge";

/**
 * Every place of Git stands in one frame: the page
 * begins under the title bar and runs to the window's edge, and going from place to place moves
 * neither the list nor the page. The context column is built only where it fits beside the list and the reader.
 */

const CHANGES = [{ path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null }];

const WIDTHS: Array<[number, boolean]> = [
  [1440, false],
  [1920, true],
  [2560, true],
];

for (const [width, context] of WIDTHS) {
  test(`every place keeps one list edge and one page (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installDesktopRailRuntime(page, {}, undefined, {
      gitStatus: { changedCount: 1, changes: CHANGES, ahead: 0, behind: 0, headHash: "f".repeat(40) },
    });
    await mountDesktopVault(page);
    await openOntology(page);

    const frame = (row: string) =>
      page.evaluate((rowId) => {
        const list = document.querySelector(`[data-testid="${rowId}"]`)!;
        const listRight = list.closest("div[id]")!.getBoundingClientRect().right;
        const bar = document.querySelector('[data-testid="git-bar"]')!.getBoundingClientRect();
        const reader = document.elementFromPoint(document.querySelector("[data-page-sheet]")!.getBoundingClientRect().right - 2, bar.bottom + 4)!;
        return {
          listRight,
          hasPageUnderBar: reader.closest('[data-testid="atlas-git-workbench"]') !== null,
        };
      }, row);
    const ontology = await frame("atlas-git-history-item");
    expect(ontology.hasPageUnderBar, "the page begins under the bar and reaches the sheet's edge").toBe(true);
    const open = page.getByTestId("atlas-git-change-row").and(page.locator("[aria-current=true]"));
    const openBox = (await open.boundingBox())!;
    expect(Math.abs(ontology.listRight - 10 - (openBox.x + openBox.width)), "the open row is whole inside its column").toBeLessThanOrEqual(1);
    await expect(page.getByTestId("atlas-git-context")).toHaveCount(context ? 1 : 0);

    await goToPlace(page, "changes");
    await expect(page.getByTestId("git-column")).toBeVisible();
    const repositoryListRight = await page.getByTestId("git-column").evaluate((column) => column.parentElement!.getBoundingClientRect().right);
    expect(Math.abs(repositoryListRight - ontology.listRight), "going to another place moves no edge").toBeLessThanOrEqual(1);
  });
}
