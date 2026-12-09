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

  test("at the smallest window the detail stands beside the list without a press, and the page never scrolls", async ({ page }) => {
    await openSetup(page, { viewport: { width: 1040, height: 720 } });
    await expect(page.getByTestId("harness-setup")).toHaveAttribute("data-harness-layout", "compact");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("harness-detail-pane")).toBeVisible();
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
    const loop = (await page.getByTestId("harness-loop").boundingBox())!;
    const list = (await page.getByTestId("harness-items").boundingBox())!;
    expect(loop.y + loop.height, "the loop should stand above the list").toBeLessThanOrEqual(list.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(720);

    await category(page, "scripts").click();
    await item(page, "script:test:cart").click();
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", "script:test:cart");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("at phone width the stages stack above the items and the detail follows them, inline", async ({ page }) => {
    await openSetup(page, { viewport: { width: 390, height: 844 } });
    const titles = page.locator("[data-harness-stage] h2");
    await expect(titles).toHaveCount(3);
    for (const title of await titles.all()) {
      const clipped = await title.evaluate((node) => node.scrollWidth - node.clientWidth);
      expect(clipped, "a stage title is clipped at 390px").toBeLessThanOrEqual(0);
    }
    const loop = (await page.getByTestId("harness-loop").boundingBox())!;
    const list = (await page.getByTestId("harness-items").boundingBox())!;
    const detail = (await page.getByTestId("harness-detail-pane").boundingBox())!;
    expect(list.y, "the items should follow the stages").toBeGreaterThanOrEqual(loop.y + loop.height - 1);
    expect(detail.y, "the detail should follow the items").toBeGreaterThanOrEqual(list.y + list.height - 1);

    await page.locator('[data-harness-stage="guardrails"] [data-harness-problem="hook-missing"]').click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
  });
});
