import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { FIXTURE_VAULT } from "../fixture-vault";

const PROJECT_PAGE = "/ko/project/fallback/?slug=storefront&guides=off";
const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
const committed = (days: number) => ({ exists: true, isDir: false, lastChangedAt: daysAgo(days) });
/**
 * Git's answer for the fixture: every document written 20 days ago and every element's code 30, so
 * nothing drifts, except the checkout capability, whose document is six days old and code a day.
 */
const GIT_PATH_CHANGES = {
  ...Object.fromEntries(Object.keys(FIXTURE_VAULT).map((file) => [file, committed(20)])),
  ...Object.fromEntries(Object.values(FIXTURE_VAULT).flatMap((text) => [...text.matchAll(/^path: (.+)$/gm)].map((match) => [match[1], committed(30)]))),
  "capabilities/checkout.md": committed(6),
  "src/features/checkout/service.ts": committed(1),
};

async function openProjectPage(page: Page) {
  await installDesktopRailRuntime(page, {}, undefined, { gitPathChanges: GIT_PATH_CHANGES });
  await mountDesktopVault(page, "ko");
  await page.goto(PROJECT_PAGE);
  await expect(page.getByTestId("project-detail-header")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  // The blocks rise in once; measure them where they stand.
  await page.getByTestId("project-detail-map").evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
}

test.describe("the Overview reads as a map of the project", () => {
  test.use({ viewport: { width: 1512, height: 982 } });

  test("the header, the legend, the map, its relations band and what to check sit in the first screen at 1280x720 and 1040x720", async ({ page }) => {
    for (const [width, height] of [
      [1280, 720],
      [1040, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      if (width === 1280) await openProjectPage(page);
      // The band ends one breath above the window's bottom at most, once the map has laid out for this window.
      await expect.poll(async () => {
        const band = (await page.getByTestId("project-detail-relations").boundingBox())!;
        return band.y + band.height;
      }).toBeLessThanOrEqual(height - 40 + 1);
      for (const testId of ["project-detail-header", "project-detail-legend", "project-detail-map", "project-detail-relations", "project-detail-drift"]) {
        const box = (await page.getByTestId(testId).boundingBox())!;
        expect(box.y + box.height, `${testId} ends below the first screen at ${width}`).toBeLessThanOrEqual(height);
      }
      // What to check stays a column beside the map, not a section under it.
      const [map, drift] = [(await page.getByTestId("project-detail-map").boundingBox())!, (await page.getByTestId("project-detail-drift").boundingBox())!];
      expect(drift.x, `what to check falls under the map at ${width}`).toBeGreaterThanOrEqual(map.x + map.width);
    }
  });

  test("a capability whose code changed after its document draws a labelled drift row under its reason and folds its tile's corner", async ({ page }) => {
    await openProjectPage(page);
    const drift = page.getByTestId("project-detail-drift-row").and(page.locator('[data-reason="stale"]'));
    await expect(drift).toHaveCount(1);
    await expect(drift.getByTestId("project-detail-to-check-name")).toHaveAttribute("href", /\/topology\/\?mode=focus&p=capability%3Acheckout$/);
    const [documentTick, codeTick] = [(await drift.getByTestId("project-detail-drift-document").boundingBox())!, (await drift.getByTestId("project-detail-drift-code").boundingBox())!];
    expect(documentTick.x, "the document tick sits before the code tick on the 14-day axis").toBeLessThan(codeTick.x);
    // Each tick is named under it, apart from the other.
    const [documentLabel, codeLabel] = [drift.getByTestId("project-detail-drift-label-document"), drift.getByTestId("project-detail-drift-label-code")];
    await expect(documentLabel).toHaveText("문서 6일 전");
    await expect(codeLabel).toHaveText("코드 어제");
    const [documentBox, codeBox] = [(await documentLabel.boundingBox())!, (await codeLabel.boundingBox())!];
    expect(documentBox.x + documentBox.width).toBeLessThan(codeBox.x);
    // The reasons are headers in words, each over its own rows.
    await expect(page.getByTestId("project-detail-to-check-group").first()).toHaveAttribute("data-reason", "stale");
    await expect(page.getByTestId("project-detail-to-check-group").first().getByRole("heading")).toHaveText("문서를 쓴 뒤 코드가 바뀜 · 1");
    const cell = page.locator('[data-testid="project-detail-capability-cell"][data-cell-id="capability:checkout"]');
    await expect(cell).toHaveAttribute("data-stale", "true");
    await expect(cell.getByTestId("project-detail-capability-fold")).toBeVisible();
    await expect(cell).toContainText("문서 6일 전 · 코드 어제");
    // Every row's action opens the document it is settled in, and says what it does.
    for (const row of await page.getByTestId("project-detail-drift-row").all()) {
      await expect(row.getByTestId("project-detail-to-check-act")).toHaveAttribute("href", /\/docs\/\?slug=/);
    }
    await expect(drift.getByTestId("project-detail-to-check-act")).toHaveText("문서 다시 보기");
    await expect(page.getByTestId("project-detail-changed-map-link")).toHaveAttribute("href", /\/topology\/\?recent=auto$/);
  });

  test("while Git is still read, the fold key dims and what to check holds skeleton rows, not a verdict", async ({ page }) => {
    await installDesktopRailRuntime(page, {}, undefined, { gitPathChanges: GIT_PATH_CHANGES });
    // The walk never answers here, so the page stays in the state it shows while Git is read.
    await page.addInitScript(() => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (command, args) => (command === "git_paths_last_change" ? new Promise(() => {}) : invoke(command, args));
    });
    await mountDesktopVault(page, "ko");
    await page.goto(PROJECT_PAGE);
    await expect(page.getByTestId("project-detail-to-check-reading")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("project-detail-drift")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByTestId("project-detail-stale-legend")).toHaveCSS("opacity", "0.4");
    await expect(page.getByTestId("project-detail-drift-row")).toHaveCount(0);
    await expect(page.getByTestId("project-detail-to-check-empty")).toHaveCount(0);
    await expect(page.getByTestId("project-detail-capability-fold")).toHaveCount(0);
  });

  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`the map and the side column share the page with one gap and equal rows at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openProjectPage(page);
      const layout = await page.evaluate(() => {
        const box = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
        const heights = (testId: string) => [...document.querySelectorAll(`[data-testid="${testId}"]`)].map((node) => Math.round(node.getBoundingClientRect().height));
        return {
          body: box("project-detail-body"),
          map: box("project-detail-map"),
          side: box("project-detail-now"),
          driftHeights: heights("project-detail-to-check-name"),
          changedHeights: heights("project-detail-changed-row"),
        };
      });
      expect(layout.map.left).toBeCloseTo(layout.body.left, 0);
      expect(layout.side.left - layout.map.right, "the map and the side column stand one gap apart").toBeCloseTo(24, 0);
      expect(layout.side.right).toBeCloseTo(layout.body.right, 0);
      expect(Math.round(layout.side.width)).toBe(344);
      expect(new Set(layout.driftHeights).size, "drift rows differ in height").toBeLessThanOrEqual(1);
      expect(new Set(layout.changedHeights).size, "changed rows differ in height").toBeLessThanOrEqual(1);
    });
  }

  test("domains stand as columns of one height whose widths follow their concept counts, every concept one tile", async ({ page }) => {
    await openProjectPage(page);
    const blocks = await page.getByTestId("project-detail-domain-block").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        const tiles = node.querySelectorAll('[data-testid="project-detail-capability-cell"], [data-testid="project-detail-element-tile"]').length;
        return { width: box.width, height: box.height, top: box.top, tiles, total: Number(node.querySelector('[data-testid="project-detail-domain-total"]')?.textContent) };
      }),
    );
    expect(blocks.length).toBeGreaterThan(1);
    const [largest, smallest] = [blocks[0], blocks.at(-1)!];
    expect(largest.total, "the first column is the largest domain").toBe(Math.max(...blocks.map((block) => block.total)));
    expect(new Set(blocks.map((block) => `${block.top}:${block.height}`)).size, "one row of equal columns").toBe(1);
    // The 8px gaps take a few percent; the ratio of two widths is the ratio of their concept totals.
    expect(smallest.width / largest.width).toBeCloseTo(smallest.total / largest.total, 1);
    expect(blocks.map((block) => block.tiles)).toEqual(blocks.map((block) => block.total));
    // Every tile carries a fact under its name.
    const facts = await page.getByTestId("project-detail-tile-fact").evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
    expect(facts).toHaveLength(blocks.reduce((sum, block) => sum + block.tiles, 0));
    expect(facts.every((fact) => fact.length > 0)).toBe(true);
    // The band names the pairs the domains lean on each other through.
    await expect(page.getByTestId("project-detail-relations-total")).toHaveText("7");
    expect(await page.getByTestId("project-detail-relation-pair").evaluateAll((rows) => rows.map((row) => row.getAttribute("aria-label")))).toEqual([
      "주문–정산, 관계 3개",
      "주문–카탈로그, 관계 3개",
      "카탈로그–정산, 관계 1개",
    ]);
  });

  test("a selected capability opens its inspector beside the map, and Escape puts it back", async ({ page }) => {
    await openProjectPage(page);
    const cell = page.locator('[data-testid="project-detail-capability-cell"][data-cell-id="capability:checkout"]');
    await cell.click();
    const inspector = page.getByTestId("project-detail-inspector");
    await expect(inspector).toBeVisible();
    await expect(inspector.getByTestId("project-detail-inspector-map")).toHaveAttribute("href", /\/topology\/\?mode=focus&p=capability%3Acheckout$/);
    await expect(inspector.getByTestId("project-detail-inspector-drift")).toBeVisible();
    // A seat beside the map, never a modal over it.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const [inspectorBox, mapBox] = [(await inspector.boundingBox())!, (await page.getByTestId("project-detail-map").boundingBox())!];
    expect(inspectorBox.x).toBeGreaterThanOrEqual(mapBox.x + mapBox.width);
    await page.keyboard.press("Escape");
    await expect(inspector).toHaveCount(0);
    await expect(cell).toHaveAttribute("aria-pressed", "false");
  });

  test("nothing unfolds in place, and the hand-off preview opens a dialog from the menu", async ({ page }) => {
    await openProjectPage(page);
    // The rail's settings menu is shell chrome; the page is everything inside `main`.
    await expect(page.locator("#main details")).toHaveCount(0);
    await page.getByTestId("project-detail-more").click();
    await page.getByTestId("project-detail-handoff-preview").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("pre")).toContainText('get_concepts({slugs:["storefront"]})');
  });

  test("the overflow menu opens under its trigger with right edges aligned", async ({ page }) => {
    await openProjectPage(page);
    const trigger = page.getByTestId("project-detail-more");
    await trigger.click();
    const menu = page.getByTestId("project-detail-more-menu");
    await expect(menu).toBeVisible();
    await menu.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
    const [triggerBox, menuBox] = [(await trigger.boundingBox())!, (await menu.boundingBox())!];
    expect(menuBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);
    expect(menuBox.y - (triggerBox.y + triggerBox.height)).toBeLessThan(12);
    expect(Math.abs(menuBox.x + menuBox.width - (triggerBox.x + triggerBox.width))).toBeLessThan(1);
    await expect(page.getByTestId("project-detail-changes-link")).toHaveAttribute("href", /\/changes\/$/);
  });
});
