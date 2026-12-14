import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { installDesktopBridge, openOntologyAutomations } from "../rounds-desktop-bridge";
import { waitForPageSettled } from "../settle";

/**
 * The automation builder's geometry at the two widths the spec names, in dark mode: the chain and
 * its inset share the 960 column without overlap, the three blocks keep one height, and nothing
 * opens as a dialog. Each state is captured for the pull request.
 */

/** A capture for the pull request, kept under the run's output folder; never committed. */
async function capture(page: Page, testInfo: TestInfo, name: string) {
  await waitForPageSettled(page);
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.describe("the automation builder's widths", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await installDesktopBridge(page, { seedRounds: false });
  });

  for (const width of [1512, 1024]) {
    test(`fits the chain and its inset in the column at ${width} wide, in every state it draws`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 945 });
      await openOntologyAutomations(page);
      await capture(page, testInfo, `${width}-empty`);

      await page.getByTestId("automations-stage-new").click();
      await capture(page, testInfo, `${width}-editing`);
      const blocks = await page.locator('[data-testid^="automation-block-"]').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
      const inset = await page.getByTestId("automation-inset").boundingBox();
      const column = await page.getByTestId("automation-builder").boundingBox();
      if (!inset || !column) throw new Error("the builder was not drawn");
      for (const [index, block] of blocks.entries()) {
        expect(block.right, `block ${index} stays inside the column`).toBeLessThanOrEqual(column.x + column.width + 0.5);
        if (width >= 1024) expect(block.right <= inset.x || block.top >= inset.y + inset.height || block.bottom <= inset.y, `block ${index} clears the inset`).toBe(true);
      }
      expect(new Set(blocks.map((block) => Math.round(block.height))).size, "the three blocks share one height").toBe(1);
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);

      await page.getByTestId("automation-block-then").click();
      await page.getByTestId("automation-pick-markAccurate").click();
      await capture(page, testInfo, `${width}-invalid`);

      await page.getByTestId("automation-block-do").click();
      await page.getByTestId("automation-change-block").click();
      await page.getByTestId("automation-pick-recheckConcepts").click();
      await capture(page, testInfo, `${width}-recheck`);
      const cut = await page.locator('[data-testid^="automation-block-"] span').evaluateAll((spans) => spans.filter((span) => getComputedStyle(span).webkitLineClamp !== "none" && span.scrollHeight > span.clientHeight + 1).map((span) => span.textContent));
      expect(cut, "no block hides part of what it does").toEqual([]);
      await page.getByTestId("automation-save").click();
      await expect(page.getByTestId("automation-builder")).toHaveCount(0);
      await capture(page, testInfo, `${width}-saved`);
    });
  }
});
