import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { installDesktopBridge } from "../rounds-desktop-bridge";
import { waitForPageSettled } from "../settle";

/**
 * The automation builder in the app: three blocks, When → Do → Then, replacing the schedule forms.
 * What a chain saves is `automation-chain.test.ts`; this walks what a person presses.
 */

type StubWindow = { __roundsStubFiles: Record<string, string> };

async function openOntologyAutomations(page: Page) {
  await page.goto("/en/");
  const door = page.getByRole("button", { name: /^Open (?:a|my) folder/ });
  await door.first().waitFor({ timeout: 25_000 });
  await door.first().click();
  await page.getByRole("heading", { name: "Map", level: 1 }).waitFor({ timeout: 30_000 });
  await page.getByTestId("app-nav-rail-item-automations").click();
  await page.locator('[data-automations-lane="ontology"][data-automations-state="ready"]').waitFor({ timeout: 30_000 });
}

const storedRounds = (page: Page) =>
  page.evaluate(() => {
    const text = (window as unknown as StubWindow).__roundsStubFiles[".ontology-atlas/rounds.json"];
    return text ? (JSON.parse(text).rounds as { id: string; kind: string; limit?: number }[]) : [];
  });

/** A capture for the pull request, kept under the run's output folder; never committed. */
async function capture(page: Page, testInfo: TestInfo, name: string) {
  await waitForPageSettled(page);
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.describe("the automation builder", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await installDesktopBridge(page, { seedRounds: false });
  });

  test("builds a recheck from blocks, saves it into the list and returns focus; Escape leaves without writing", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 945 });
    await openOntologyAutomations(page);

    await page.getByTestId("automations-stage-new").click();
    const builder = page.getByTestId("automation-builder");
    await expect(page.getByTestId("automation-block-do")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(builder).toHaveCount(0);
    await expect(page.getByTestId("automations-new")).toBeFocused();
    expect(await storedRounds(page)).toEqual([]);

    await page.getByTestId("automations-new").click();
    await page.getByTestId("automation-change-block").click();
    await page.getByTestId("automation-pick-recheckConcepts").click();
    await expect(page.getByTestId("automation-problem")).toBeVisible();
    await expect(page.getByTestId("automation-connector-1")).toHaveAttribute("data-joint", "broken");
    await page.getByTestId("automation-block-then").click();
    await page.getByTestId("automation-pick-markAccurate").click();
    await expect(page.getByTestId("automation-connector-1")).toHaveAttribute("data-joint", "joined");
    await expect(page.getByTestId("automation-preview")).toHaveAttribute("data-preview", "recheckMark");
    await page.getByTestId("automation-save").click();

    await expect(builder).toHaveCount(0);
    await expect(page.getByTestId("automations-list-count")).toHaveText("1");
    await expect(page.getByTestId("automations-new")).toBeFocused();
    expect((await storedRounds(page)).map(({ kind, limit }) => ({ kind, limit }))).toEqual([{ kind: "recheck", limit: 10 }]);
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
      await page.getByTestId("automation-save").click();
      await expect(page.getByTestId("automation-builder")).toHaveCount(0);
      await capture(page, testInfo, `${width}-saved`);
    });
  }
});
