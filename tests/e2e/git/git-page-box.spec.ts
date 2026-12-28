import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { openOntologyTab } from "./git-bridge";

/**
 * Git's two tabs stand in one frame: the list's text starts under the bar's folder name, the page
 * beside it begins under the title bar and runs to the window's edge, and a change of tab moves
 * neither. The context column is built only where it fits beside the list and the reader.
 */

const CHANGES = [{ path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null }];

const WIDTHS: Array<[number, boolean]> = [
  [1440, false],
  [1920, true],
  [2560, true],
];

for (const [width, context] of WIDTHS) {
  test(`both tabs keep one list edge and one page (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installDesktopRailRuntime(page, {}, undefined, {
      gitStatus: { changedCount: 1, changes: CHANGES, ahead: 0, behind: 0, headHash: "f".repeat(40) },
    });
    await mountDesktopVault(page);
    await openOntologyTab(page);

    const frame = (row: string) =>
      page.evaluate((rowId) => {
        const textStart = (within: Element) => {
          const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect().left;
          }
          return Number.NaN;
        };
        const list = document.querySelector(`[data-testid="${rowId}"]`)!;
        const listRight = list.closest("div[id]:not([role=tabpanel])")!.getBoundingClientRect().right;
        const bar = document.querySelector("[data-page-header-bar]")!.getBoundingClientRect();
        const reader = document.elementFromPoint(document.querySelector("[data-page-sheet]")!.getBoundingClientRect().right - 2, bar.bottom + 4)!;
        return {
          folderX: textStart(document.querySelector("[data-page-header-crumbs]")!),
          textX: textStart(list),
          listRight,
          hasPageUnderBar: reader.closest("[role=tabpanel]") !== null,
        };
      }, row);
    const ontology = await frame("atlas-git-history-item");
    expect(Math.abs(ontology.textX - ontology.folderX), "the list's text starts under the folder's name").toBeLessThanOrEqual(2);
    expect(ontology.hasPageUnderBar, "the page begins under the title bar and reaches the sheet's edge").toBe(true);
    const open = page.getByTestId("atlas-git-change-row").and(page.locator("[aria-current=true]"));
    const openBox = (await open.boundingBox())!;
    expect(Math.abs(openBox.x + openBox.width - ontology.listRight), "the open row touches its page").toBeLessThanOrEqual(1);
    await expect(page.getByTestId("atlas-git-context")).toHaveCount(context ? 1 : 0);

    await page.getByTestId("git-tab-repository").click();
    await expect(page.getByTestId("git-column")).toBeVisible();
    const repositoryListRight = await page.getByTestId("git-column").evaluate((column) => column.parentElement!.getBoundingClientRect().right);
    expect(Math.abs(repositoryListRight - ontology.listRight), "a change of tab moves no edge").toBeLessThanOrEqual(1);
  });
}
