import { expect, test, type Page } from "@playwright/test";

import {
  CROWDED_SOURCE,
  installHarnessRuntime,
  mountHarnessVault,
} from "../harness-tab-fixture";

/*
 * How each hook, script and copy is filed and judged (a command with no script, a Codex hook's
 * approval gate, unwired scripts, a copy that differs from its twin) is proven in
 * `src/widgets/harness-setup/model/harness-setup.test.ts`; these keep the page's layout and focus.
 */

type SetupOptions = { source?: Record<string, string>; locale?: string; viewport?: { width: number; height: number } };

async function openSetup(page: Page, { source, locale = "ko", viewport }: SetupOptions = {}) {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installHarnessRuntime(page, { sourceOverrides: source });
  await mountHarnessVault(page);
  if (viewport) await page.setViewportSize(viewport);
  await page.goto(`/${locale}/architecture/`);
  await expect(page.getByTestId("harness-setup")).toBeVisible({ timeout: 30_000 });
}

const category = (page: Page, id: string) => page.getByTestId("harness-categories").locator(`[data-harness-group="${id}"]`);
const item = (page: Page, key: string) => page.getByTestId("harness-items").locator(`[data-harness-item="${key}"]`);
const items = (page: Page) => page.getByTestId("harness-items").locator("[role=option]");
const problemChip = (page: Page, kind: string) =>
  page.getByTestId("harness-problems").locator(`[data-harness-problem="${kind}"]`);

test.describe("harness Setup files and statuses", () => {
  test("a crowded repository keeps the page inside the window and scrolls its lists", async ({ page }) => {
    await openSetup(page, { source: CROWDED_SOURCE });
    const blocking = category(page, "blockingHooks");
    await expect(blocking.locator("[data-harness-group-count]")).toHaveText("21");
    await blocking.click();
    await expect(items(page)).toHaveCount(21);
    await expect
      .poll(() => page.getByTestId("harness-items").evaluate((node) => node.scrollHeight - node.clientHeight), {
        message: "the long item list should scroll inside its pane",
      })
      .toBeGreaterThan(0);
    const box = (await page.getByTestId("harness-setup").boundingBox())!;
    expect(box.y + box.height, "the Setup slot grew past the window").toBeLessThanOrEqual(900);
  });

  test("at phone width the items follow the categories and a file opens in a dialog that returns focus", async ({ page }) => {
    await openSetup(page, { viewport: { width: 390, height: 844 } });
    const titles = page.locator("[data-harness-section] h2");
    await expect(titles).toHaveCount(3);
    for (const title of await titles.all()) {
      const clipped = await title.evaluate((node) => node.scrollWidth - node.clientWidth);
      expect(clipped, "an area title is clipped at 390px").toBeLessThanOrEqual(0);
    }
    const categories = (await page.getByTestId("harness-categories").boundingBox())!;
    const list = (await page.getByTestId("harness-items").boundingBox())!;
    expect(list.y, "the items should follow the categories").toBeGreaterThanOrEqual(categories.y + categories.height - 1);
    await expect(page.getByTestId("harness-item-detail")).toHaveCount(0);

    await problemChip(page, "hook-missing").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
    await page.getByTestId("harness-detail-close").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(problemChip(page, "hook-missing")).toBeFocused();
  });

  test("at phone width Escape closes an opened file and returns to its row where the list stood", async ({ page }) => {
    await openSetup(page, { viewport: { width: 390, height: 844 } });
    await category(page, "scripts").click();
    const row = item(page, "script:test:cart");
    await row.scrollIntoViewIfNeeded();
    const scroll = page.getByTestId("harness-setup");
    const before = await scroll.evaluate((node) => node.scrollTop);
    expect(before, "the row should sit below the first screen").toBeGreaterThan(0);

    await row.click();
    await expect(page.getByTestId("harness-item-detail")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toBeFocused();
    expect(await scroll.evaluate((node) => node.scrollTop)).toBe(before);
  });
});
