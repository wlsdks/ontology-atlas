import { expect, test, type Page } from "@playwright/test";

import {
  CROWDED_SOURCE,
  installHarnessRuntime,
  mountHarnessVault,
} from "../harness-tab-fixture";

/*
 * How each hook, script and copy is filed and judged (a command with no script, a Codex hook's
 * approval gate, unwired scripts, a copy that differs from its twin) is proven in
 * `src/widgets/harness-setup/model/harness-setup.test.ts`; these keep the section tabs' layout.
 */

type SectionOptions = { source?: Record<string, string>; locale?: string; viewport?: { width: number; height: number } };

async function openSection(page: Page, view: string, { source, locale = "ko", viewport }: SectionOptions = {}) {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installHarnessRuntime(page, { sourceOverrides: source });
  await mountHarnessVault(page);
  if (viewport) await page.setViewportSize(viewport);
  await page.goto(`/${locale}/architecture/?view=${view}`);
  await expect(section(page, view)).toBeVisible({ timeout: 30_000 });
}

const section = (page: Page, id: string) => page.locator(`[data-testid="harness-section"][data-harness-section="${id}"]`);
const rows = (page: Page, id: string) => section(page, id).locator("[role=option]");

/** Every element under the page scroller that scrolls on its own. */
async function innerScrollers(page: Page): Promise<string[]> {
  return page.getByTestId("harness-scroll").evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("*")]
      .filter((node) => {
        const style = getComputedStyle(node);
        return (
          (/auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) ||
          (/auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1)
        );
      })
      .map((node) => `${node.tagName.toLowerCase()}.${node.className.toString().slice(0, 80)}`),
  );
}

test.describe("harness section tabs: files and statuses", () => {
  test("a crowded repository scrolls as one page under a header that stays", async ({ page }) => {
    await openSection(page, "guardrails", { source: CROWDED_SOURCE });
    await expect.poll(() => rows(page, "guardrails").count()).toBeGreaterThanOrEqual(21);
    expect(await innerScrollers(page)).toEqual([]);
    await page.getByTestId("harness-scroll").evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    await expect(rows(page, "guardrails").last()).toBeInViewport();
    await expect(page.getByTestId("harness-views")).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollHeight), "the document itself scrolled").toBe(900);
  });

  test("at the smallest window the detail stands beside the list without a press", async ({ page }) => {
    await openSection(page, "guardrails", { viewport: { width: 1040, height: 720 } });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
    const list = (await page.getByTestId("harness-items").boundingBox())!;
    const detail = (await page.getByTestId("harness-detail-pane").boundingBox())!;
    expect(detail.x, "the detail should stand right of the list").toBeGreaterThanOrEqual(list.x + list.width - 1);

    await page.locator("#harness-tab-checks").click();
    await section(page, "checks").locator('[data-harness-item="script:test:cart"]').click();
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", "script:test:cart");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("at phone width the detail follows the list, inline, and a problem's Show selects its row", async ({ page }) => {
    await openSection(page, "guardrails", { viewport: { width: 390, height: 844 } });
    const title = section(page, "guardrails").getByRole("heading", { level: 2 }).first();
    // The heading's own box, not its scroll width: the (i) inside it holds a hidden popover.
    const heading = (await title.boundingBox())!;
    expect(heading.x + heading.width, "the tab title runs past a 390px window").toBeLessThanOrEqual(390);
    const list = (await page.getByTestId("harness-items").boundingBox())!;
    const detail = (await page.getByTestId("harness-detail-pane").boundingBox())!;
    expect(detail.y, "the detail should follow the list").toBeGreaterThanOrEqual(list.y + list.height - 1);

    await page.getByTestId("harness-problem-show").first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
  });
});
