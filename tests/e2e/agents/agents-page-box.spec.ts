import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Agents' work tabs wear the title bar's own box: the lede and the chat panel start at the bar's
 * folder name and end at the bar's right edge. With no agent found, the chat panel's empty detail
 * draws a centred stage holding Find agents again, which then leaves the toolbar row.
 */

for (const width of [1440, 1920, 2560]) {
  test(`the chat tab stands in the page box and its empty detail offers the search (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    // With no agent installed one press of the Agents tile opens Agent setup.
    const agentsTile = page.getByTestId("app-nav-rail-item-workStatus");
    await expect(agentsTile).toHaveAttribute("href", /\/agents\//);
    await agentsTile.click();
    // A folder no agent reads yet lands on MCP; this measures the chat tab.
    await page.getByTestId("agents-tab-agents").click();
    const stage = page.getByTestId("agents-chat-empty");
    await expect(stage).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);

    await expect(stage.getByTestId("agents-find-again")).toBeVisible();
    await expect(page.locator("[data-page-toolbar] [data-testid='agents-find-again']")).toHaveCount(0);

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

/* Found at 1512 wide: the description stood beside the name and cut it for 41 of the 47 bundled agents. */
for (const width of [1512, 1920]) {
  test(`an agent's description stands below its whole name (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 949 });
    const agent = (id: string, label: string, description: string) => ({
      id, label, description, verified: false, isolated: true, icon: null, brandInk: null, website: "https://example.com",
      license: null, launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, state: "ready",
    });
    const runtimes = [
      agent("short-acp", "A coding agent with a long name", "Short words."),
      agent("long-acp", "Antigravity", "A local, extensible, open source agent that automates engineering tasks"),
    ];
    await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
    await mountDesktopVault(page);
    // With an agent installed the Agents tile opens the board, whose header opens Agent setup.
    await page.getByTestId("app-nav-rail-item-workStatus").click();
    await page.getByTestId("work-status-agent-setup").click();
    // A folder no agent reads yet lands on MCP; this measures the chat tab.
    await page.getByTestId("agents-tab-agents").click();
    for (const { id, label } of runtimes) {
      await page.getByTestId(`agents-chat-row-${id}`).click();
      const name = page.locator("#agents-chat-detail-name");
      await expect(name).toHaveText(label);
      // The registry's English line waits behind Details; each agent's detail opens with it closed.
      await page.getByTestId("agents-chat-details").click();
      await expect(page.getByTestId("agents-chat-description")).toBeVisible();
      const read = await name.evaluate((heading) => {
        const description = document.querySelector('[data-testid="agents-chat-description"]')!;
        return {
          cut: heading.scrollWidth > heading.clientWidth,
          below: description.getBoundingClientRect().top >= heading.getBoundingClientRect().bottom,
        };
      });
      expect(read, id).toEqual({ cut: false, below: true });
    }
  });
}
