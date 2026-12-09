import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

const PROJECT_PAGE = "/ko/project/fallback/?slug=storefront&guides=off";

async function openProjectPage(page: Page) {
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  await page.goto(PROJECT_PAGE);
  await expect(page.getByTestId("project-detail-identity")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
}

test.describe("project page reads as a brief", () => {
  test.use({ viewport: { width: 1512, height: 982 } });

  test("the lead paragraph is inside the first viewport at 1280x720", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openProjectPage(page);
    const lead = page.getByTestId("project-detail-lead");
    await expect(lead).toBeVisible();
    const box = (await lead.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, "the lead paragraph ends below the first screen").toBeLessThanOrEqual(720);
  });

  test("the first screen at 1280x720 holds the lead, what to check, what changed and the composition heading", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openProjectPage(page);
    const firstToCheck = page.getByTestId("project-detail-to-check-row").or(page.getByTestId("project-detail-to-check-empty")).first();
    await expect(firstToCheck).toBeVisible();
    for (const [name, locator] of [
      ["lead paragraph", page.getByTestId("project-detail-lead")],
      ["to-check heading", page.getByTestId("project-detail-to-check-heading")],
      ["first to-check row", firstToCheck],
      ["changed heading", page.getByTestId("project-detail-changed-heading")],
      ["composition heading", page.locator("#project-detail-composition-title")],
    ] as const) {
      const box = (await locator.boundingBox())!;
      expect(box.y + box.height, `the ${name} ends below the first screen`).toBeLessThanOrEqual(720);
    }
  });

  test("every row names one action and opens where it is resolved", async ({ page }) => {
    await openProjectPage(page);
    const rows = page.getByTestId("project-detail-to-check-row");
    // The sample raises one document and changes another after review, so rows exist to check.
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) {
      const reason = await row.getAttribute("data-reason");
      const href = (await row.getAttribute("href"))!;
      // A stale capability is judged beside its code on the map; every other reason in its document.
      if (reason === "stale") expect(href).toMatch(/\/topology\/\?mode=focus&p=/);
      else expect(href).toMatch(/\/docs\/\?slug=/);
      await expect(row.getByTestId("project-detail-to-check-action"), "a row names the one action it opens").not.toBeEmpty();
    }
    await expect(page.getByTestId("project-detail-changed-map-link")).toHaveAttribute("href", /\/topology\/\?recent=auto$/);
    await expect(page.getByTestId("project-detail-changes-link")).toHaveAttribute("href", /\/changes\/$/);
  });

  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`band A leaves no blank run wider than 12% of the column and keeps rows equal at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openProjectPage(page);
      const band = await page.evaluate(() => {
        const box = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
        const heights = (testId: string) => [...document.querySelectorAll(`[data-testid="${testId}"]`)].map((el) => Math.round(el.getBoundingClientRect().height));
        return {
          column: box("project-detail-identity"),
          lead: box("project-detail-body"),
          toCheck: box("project-detail-to-check"),
          changed: box("project-detail-changed"),
          toCheckHeights: heights("project-detail-to-check-row"),
          changedHeights: heights("project-detail-changed-row"),
        };
      });
      if (width < 1920) {
        // Two columns: what changed sits under the brief, and what to check runs beside both.
        expect(band.changed.left, "what changed starts at the brief's left edge").toBeCloseTo(band.lead.left, 0);
        expect(band.changed.right, "what changed stays inside the brief's column").toBeLessThanOrEqual(band.toCheck.left);
        expect(band.changed.top - band.lead.bottom, "what changed sits right under the brief").toBeLessThanOrEqual(48);
      }
      const gaps = {
        "brief to what to check": band.toCheck.left - band.lead.right,
        "what to check to the column edge": band.column.right - Math.max(band.toCheck.right, band.changed.right),
      };
      console.log(`[band A ${width}] column ${Math.round(band.column.width)} gaps ${JSON.stringify(gaps)}`);
      for (const [name, gap] of Object.entries(gaps)) {
        expect(gap / band.column.width, `${name} is ${Math.round(gap)}px`).toBeLessThanOrEqual(0.12);
      }
      expect(new Set(band.toCheckHeights).size, "to-check rows differ in height").toBeLessThanOrEqual(1);
      expect(new Set(band.changedHeights).size, "changed rows differ in height").toBeLessThanOrEqual(1);
      if (width >= 1920) expect(band.changed.top, "what changed does not share a top edge with what to check").toBe(band.toCheck.top);
    });
  }

  test("domains of different size draw blocks of proportional width", async ({ page }) => {
    await openProjectPage(page);
    const firstRow = page.getByTestId("project-detail-domain-row").first();
    await expect(firstRow).toBeVisible();
    const blocks = await firstRow.getByTestId("project-detail-domain-block").evaluateAll((nodes) =>
      nodes.map((node) => ({
        width: node.getBoundingClientRect().width,
        total: Number(node.querySelector('[data-testid="project-detail-domain-total"]')?.textContent),
      })),
    );
    expect(blocks.length, "the sample's domains share one row at this width").toBeGreaterThan(1);
    const [largest, smallest] = [blocks[0], blocks.at(-1)!];
    expect(largest.total).toBeGreaterThan(smallest.total);
    // Width follows the count: the ratio of two blocks is the ratio of their concept totals.
    expect(smallest.width / largest.width).toBeCloseTo(smallest.total / largest.total, 1);
  });

  test("a capability tile names its elements, and the tile and each element open on the map", async ({ page }) => {
    await openProjectPage(page);
    const tile = page.getByTestId("project-detail-capability-tile").filter({ has: page.getByTestId("project-detail-element-link") }).first();
    await expect(tile).toBeVisible();
    await expect(tile.getByTestId("project-detail-capability-link")).toHaveAttribute("href", /\/topology\/\?mode=focus&p=capability/);
    const element = tile.getByTestId("project-detail-element-link").first();
    await expect(element).toHaveAttribute("href", /\/topology\/\?mode=focus&p=element/);
    // The element chip sits above the tile's own link, so a press on it reaches the element.
    const box = (await element.boundingBox())!;
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("a")?.getAttribute("data-testid"), [box.x + box.width / 2, box.y + box.height / 2]);
    expect(hit).toBe("project-detail-element-link");
  });

  test("nothing unfolds in place, and the hand-off preview opens a dialog", async ({ page }) => {
    await openProjectPage(page);
    // The rail's settings menu is shell chrome; the page is everything inside `main`.
    await expect(page.locator("#main details")).toHaveCount(0);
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
  });
});
