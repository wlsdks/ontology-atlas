import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Agents' work tabs wear the title bar's own box: the lede and the chat panel start at the bar's
 * folder name and end at the bar's right edge. With no agent found, the chat panel's empty detail
 * draws a centred stage holding Find agents again, which then leaves the bar.
 */

for (const width of [1440, 1920, 2560]) {
  test(`the chat tab stands in the page box and its empty detail offers the search (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-agents").click();
    const stage = page.getByTestId("agents-chat-empty");
    await expect(stage).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);

    await expect(stage.getByTestId("agents-find-again")).toBeVisible();
    await expect(page.locator("[data-page-header-row] [data-testid='agents-find-again']")).toHaveCount(0);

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
      const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      const lede = box("agents-lede");
      const chat = box("agents-chat");
      const list = box("agents-chat-list");
      const shown = box("agents-chat-empty");
      const pane = { left: list.right, right: chat.right };
      return {
        folderX,
        barRight,
        ledeLeft: lede.left,
        chatLeft: chat.left,
        chatRight: chat.right,
        stageOffCentre: Math.abs((shown.left + shown.right) / 2 - (pane.left + pane.right) / 2),
      };
    });
    expect(Math.abs(geometry.ledeLeft - geometry.folderX), "the lede starts at the folder name").toBeLessThanOrEqual(2);
    expect(Math.abs(geometry.chatLeft - geometry.folderX), "the chat panel starts at the folder name").toBeLessThanOrEqual(2);
    expect(Math.abs(geometry.chatRight - geometry.barRight), "the chat panel ends at the bar's right edge").toBeLessThanOrEqual(2);
    expect(geometry.stageOffCentre, "the stage centres in the empty detail").toBeLessThanOrEqual(2);
  });
}
