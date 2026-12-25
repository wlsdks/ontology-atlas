import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { SMALLEST_WINDOW, setTextSize } from "../page-fit";

/**
 * The agents tab is one page of blocks: they share both edges, what a person can press ends on one of two lines, and no
 * window it opens in cuts a name or scrolls sideways.
 */

const agent = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, label, description: "A local, extensible, open source agent that automates engineering tasks", verified: true, isolated: true, icon: null,
  brandInk: null, website: "https://example.com", license: null, launchKind: "npx", cliPath: `/fixture/a-folder-with-a-long-name/bin/${id}`,
  adapterPath: null, adapterPackage: null, state: "ready", ...extra,
});

for (const [width, height] of [[1040, 720], [1440, 900], [2400, 1300]] as const) {
  test(`the blocks share both edges and the presses end on at most two lines (${width})`, async ({ page }) => {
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
    await expect(page.getByTestId("agents-plate-claude-acp")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("agents-find-again")).toBeInViewport({ ratio: 1 });
    // Every other agent, and the cell for one the list does not hold, stand there without a press.
    await expect(page.getByTestId("agents-not-here").getByRole("listitem")).toHaveCount(45);
    await expect(page.locator("html.route-crossfade")).toHaveCount(0);

    const read = await page.evaluate(() => {
      const boxes = (selector: string) => [...document.querySelectorAll(selector)].map((element) => element.getBoundingClientRect());
      const plates = boxes('[data-testid^="agents-plate-"]');
      const presses = boxes('[data-testid^="agents-plate-"] :is(button, a)').filter((box) => box.width > 0 && box.left > window.innerWidth / 2);
      return {
        plates: plates.length,
        lefts: new Set(plates.map((box) => Math.round(box.left))).size,
        rights: new Set(plates.map((box) => Math.round(box.right))).size,
        fewPressEdges: new Set(presses.map((box) => Math.round(box.right))).size <= 2,
        hasPresses: presses.length > 0,
        sideways: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    expect(read).toEqual({ plates: 2, lefts: 1, rights: 1, fewPressEdges: true, hasPresses: true, sideways: false });
    // The last of many agents can be reached; one of its pixels may be the line the frame draws over.
    await page.getByTestId("agents-chat-row-other-43").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("agents-chat-row-other-43")).toBeInViewport({ ratio: 0.99 });
  });
}

/* Found at 1040 wide: beside two presses the name was cut to its first letter. */
for (const locale of ["en", "ko"]) {
  for (const size of ["default", "larger"] as const) {
    test(`an agent's name and state read whole beside its presses in the smallest window (${locale}, ${size} text)`, async ({ page }) => {
      await page.setViewportSize(SMALLEST_WINDOW);
      await setTextSize(page, size);
      const runtimes = [agent("claude-acp", "Claude Agent")];
      await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
      await mountDesktopVault(page, locale);
      await page.getByTestId("app-nav-rail-item-agents").click();
      for (const [tab, block, name] of [
        ["agents-tab-agents", '[data-testid="agents-plate-claude-acp"]', '[data-testid="agents-plate-claude-acp"] h2'],
        ["agents-tab-mcp", "#agents-mcp-detail-name", "#agents-mcp-detail-name"],
      ] as const) {
        await page.getByTestId(tab).click();
        const heading = page.locator(name);
        await expect(heading).toBeVisible({ timeout: 60_000 });
        const cut = await page.locator(block).evaluate((element) =>
          [element, ...element.querySelectorAll("*")].filter((line) => line.clientWidth > 0 && line.scrollWidth > line.clientWidth + 1 && getComputedStyle(line).overflowX !== "visible").map((line) => line.textContent));
        expect(cut, `${tab} cuts its words`).toEqual([]);
        await expect(heading).toBeInViewport({ ratio: 1 });
      }
    });
  }
}
