import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Git's body wears the title bar's own box: the track and the columns start at the bar's folder
 * name and end at the bar's right edge, a wider window adds equal margins, and the context column
 * is built only where it fits beside the timeline and the reader.
 */

const CHANGES = [{ path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null }];

const WIDTHS: Array<[number, boolean]> = [
  [1440, false],
  [1920, true],
  [2560, true],
];

for (const [width, context] of WIDTHS) {
  test(`the body starts at the folder name and ends at the bar's edge (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installDesktopRailRuntime(page, {}, undefined, {
      gitStatus: { changedCount: 1, changes: CHANGES, ahead: 0, behind: 0, headHash: "f".repeat(40) },
    });
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(page.getByTestId("atlas-git-track")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);

    const geometry = await page.evaluate(() => {
      const crumbs = document.querySelector("[data-page-header-crumbs]")!;
      const walker = document.createTreeWalker(crumbs, NodeFilter.SHOW_TEXT);
      let folderX = Number.NaN;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        folderX = range.getBoundingClientRect().left;
        break;
      }
      const row = document.querySelector<HTMLElement>("[data-page-header-row]")!;
      const barRight = row.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(row).paddingRight);
      const body = document.querySelector('[data-testid="atlas-git-workbench"]')!.getBoundingClientRect();
      const rail = document.querySelector('[data-testid="app-nav-rail"]')!.getBoundingClientRect();
      return { folderX, barRight, left: body.left, right: body.right, leftMargin: body.left - rail.right, rightMargin: innerWidth - body.right };
    });
    expect(Math.abs(geometry.left - geometry.folderX), "the body starts at the folder name").toBeLessThanOrEqual(2);
    expect(Math.abs(geometry.right - geometry.barRight), "the body ends at the bar's right edge").toBeLessThanOrEqual(2);
    expect(Math.abs(geometry.leftMargin - geometry.rightMargin), "spare width is equal margins").toBeLessThanOrEqual(2);
    await expect(page.getByTestId("atlas-git-context")).toHaveCount(context ? 1 : 0);
  });
}
