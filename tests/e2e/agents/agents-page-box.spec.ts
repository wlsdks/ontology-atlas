import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { SMALLEST_WINDOW, setTextSize } from "../page-fit";

/**
 * The agents tab is a work area: its list starts at the rail, its page meets the window's edge, and the
 * page's text keeps one measure at the left however wide the window is.
 */

const agent = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, label, description: "A local, extensible, open source agent that automates engineering tasks", verified: true, isolated: true, icon: null,
  brandInk: null, website: "https://example.com", license: null, launchKind: "npx", cliPath: `/fixture/a-folder-with-a-long-name/bin/${id}`,
  adapterPath: null, adapterPackage: null, state: "ready", ...extra,
});

for (const [width, height] of [[1040, 720], [1440, 900], [2400, 1300]] as const) {
  test(`the list meets the rail, every row starts on one edge and only the list scrolls under many agents (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const runtimes = [
      agent("claude-acp", "Claude Agent"),
      agent("codex-acp", "Codex"),
      ...Array.from({ length: 44 }, (_, at) => agent(`other-${at}`, `Other agent ${at}`, { isolated: false, state: "cli-missing", cliPath: null })),
    ];
    await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
    await mountDesktopVault(page);
    await page.getByTestId("app-nav-rail-item-agents").click();
    // A folder no agent reads yet lands on MCP; this measures the agents tab.
    await page.getByTestId("agents-tab-agents").click();
    await expect(page.getByTestId("agents-chat-row-claude-acp")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("agents-not-here-toggle").click();
    await expect(page.getByTestId("agents-not-here").getByRole("listitem")).toHaveCount(44);
    await page.getByTestId("agents-chat-details").click();
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);

    const read = await page.evaluate(() => {
      const one = (selector: string) => document.querySelector<HTMLElement>(selector)!;
      const list = one('[data-testid="agents-chat-list"]').getBoundingClientRect();
      const pane = one('[data-testid="agents-chat-page"]').getBoundingClientRect();
      const row = one('[data-testid="agents-chat-row-claude-acp"]').getBoundingClientRect();
      const again = one('[data-testid="agents-find-again"]').getBoundingClientRect();
      const starts = ['[data-testid="agents-chat-state"] > div:last-child', '[data-testid="agents-chat-facts"] > div:last-child', '[data-testid="agents-chat-details"]', '[data-testid="agent-doctor-scan"]']
        .map((selector) => Math.round(one(selector).getBoundingClientRect().left));
      return {
        listWidth: Math.round(list.width),
        rowMeetsPage: Math.abs(row.right - pane.left),
        pageMeetsWindow: Math.abs(pane.right - window.innerWidth),
        starts: new Set(starts).size,
        measure: Math.round(one("article").getBoundingClientRect().width),
        againInView: again.bottom <= window.innerHeight,
        listScrolls: [...document.querySelectorAll('[data-testid="agents-chat-list"] > div')].some((el) => el.scrollHeight > el.clientHeight + 1),
        windowScrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
      };
    });
    expect(read).toEqual({
      listWidth: 248, rowMeetsPage: 0, pageMeetsWindow: 0, starts: 1, measure: width === 1040 ? 728 : 960, againInView: true, listScrolls: true, windowScrolls: false,
    });
  });
}

test("with no agent found the page draws one centred stage, which offers the search", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-agents").click();
  await page.getByTestId("agents-tab-agents").click();
  const stage = page.getByTestId("agents-chat-empty");
  await expect(stage).toBeVisible({ timeout: 60_000 });
  await expect(stage.getByTestId("agents-find-again")).toBeVisible();
  await expect(page.getByTestId("agents-find-again")).toHaveCount(1);
  const off = await stage.evaluate((shown) => {
    const pane = document.querySelector('[data-testid="agents-chat"]')!.getBoundingClientRect();
    const box = shown.getBoundingClientRect();
    return Math.abs((box.left + box.right) / 2 - (pane.left + pane.right) / 2);
  });
  expect(off).toBeLessThanOrEqual(2);
});

/* Found at 1040 wide: beside two presses the detail's name was cut to its first letter. */
for (const locale of ["en", "ko"]) {
  for (const size of ["default", "larger"] as const) {
    test(`an agent's name and state read whole beside its presses in the smallest window (${locale}, ${size} text)`, async ({ page }) => {
      await page.setViewportSize(SMALLEST_WINDOW);
      await setTextSize(page, size);
      const runtimes = [{
        id: "claude-acp", label: "Claude Agent", description: "Short words.", verified: true, isolated: true, icon: null, brandInk: null,
        website: "https://example.com", license: null, launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, state: "ready",
      }];
      await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
      await mountDesktopVault(page, locale);
      await page.getByTestId("app-nav-rail-item-agents").click();
      for (const [tab, name] of [["agents-tab-agents", "#agents-chat-detail-name"], ["agents-tab-mcp", "#agents-mcp-detail-name"]] as const) {
        await page.getByTestId(tab).click();
        const heading = page.locator(name);
        await expect(heading).toBeVisible({ timeout: 60_000 });
        const cut = await heading.evaluate((element) =>
          [element, ...document.querySelectorAll('[data-testid="agents-chat-state"] *')].filter((line) => line.clientWidth > 0 && line.scrollWidth > line.clientWidth + 1 && getComputedStyle(line).overflowX !== "visible").map((line) => line.textContent));
        expect(cut, `${tab} cuts its words`).toEqual([]);
        await expect(heading).toBeInViewport({ ratio: 1 });
      }
    });
  }
}
