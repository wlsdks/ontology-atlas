import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { installMapCheckBridge, NIGHTLY } from "../automations-map-check-fixture";
import { navigateInApp } from "../navigate-in-app";
import { openFolderFromFirstRun } from "../open-folder";
import { clippedText, setTextSize, SMALLEST_WINDOW } from "../page-fit";
import { installDesktopBridge, openOntologyAutomations } from "../rounds-desktop-bridge";
import { waitForAnimationsDone, waitForPageSettled } from "../settle";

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

      await page.getByTestId("automation-start-reviewOntology").click();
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

      await page.getByTestId("automation-block-when").click();
      await page.getByTestId("automation-cadence-unit").getByRole("radio").last().click();
      for (const control of ["automation-cadence-unit", "automation-cadence-day"]) {
        const shares = await page.getByTestId(control).evaluate((group) =>
          [...group.querySelectorAll('[role="radio"]')].map((radio) => radio.getBoundingClientRect().width / group.getBoundingClientRect().width));
        expect(Math.max(...shares) - Math.min(...shares), `${control}: its options share the width evenly`).toBeLessThan(0.01);
        expect(shares.reduce((sum, share) => sum + share, 0), `${control}: its options fill the width`).toBeGreaterThan(0.9);
      }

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

/** A schedule row's own geometry: its menu, its remove question and one height across widths. */
test.describe("the automation rows", () => {
  async function openFolderThen(page: Page, path: string) {
    await page.goto("/en/");
    await page.getByTestId("first-run-open").click();
    await expect(page.getByTestId("app-nav-rail")).toBeVisible();
    await page.goto(path);
  }

  async function box(locator: Locator) {
    const rect = await locator.boundingBox();
    expect(rect, "measured element has no box").not.toBeNull();
    return rect!;
  }

  test("a row's menu opens above its trigger with right edges aligned, over the table, and Escape gives focus back", async ({ page }) => {
    await installDesktopBridge(page, { seedRounds: true });
    await openFolderThen(page, '/en/automations/?guides=off&kind=documents');
    for (const id of ['r-consistency', 'r-confluence']) {
      const row = page.getByTestId(`automation-${id}`);
      const trigger = row.getByTestId('automations-row-menu');
      await trigger.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitem').first()).toBeFocused();
      await expect(menu).toHaveAttribute('data-surface-state', 'entered');
      const [menuBox, triggerBox] = await Promise.all([menu.boundingBox(), trigger.boundingBox()]);
      if (!menuBox || !triggerBox) throw new Error('the menu or its trigger was not drawn');
      expect(menuBox.y + menuBox.height, `${id}: the menu ends above its trigger`).toBeLessThanOrEqual(triggerBox.y);
      expect(Math.abs(menuBox.x + menuBox.width - (triggerBox.x + triggerBox.width)), `${id}: right edges align`).toBeLessThanOrEqual(1);
      const onTop = await menu.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [0.2, 0.5, 0.8].map((fy) => {
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height * fy);
          return !!hit && el.contains(hit);
        });
      });
      expect(onTop, `${id}: nothing covers the menu`).toEqual([true, true, true]);
      await expect(row).toHaveAttribute('aria-selected', 'false');
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  });

  test('a pass that had no agent says so on its row in one line, and every row keeps one height', async ({ page }) => {
    await installDesktopBridge(page, { seedRounds: true });
    // The local check's newest pass found a stale page, and no agent was ready to redraft it.
    await page.addInitScript(() => {
      const files = (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles;
      const path = '.ontology-atlas/rounds-ledger.jsonl';
      // After the seeded passes, whose newest stands at 09:00 of the day the test runs.
      const endedAt = new Date(new Date().setHours(10, 0, 0, 0)).toISOString();
      files[path] += `${JSON.stringify({ v: 1, id: 'p-no-agent', roundId: 'r-consistency', roundName: 'Pages still match',
        kind: 'consistency', startedAt: endedAt, endedAt, outcome: 'stale', checked: 4, stale: ['wiki/design-system'],
        written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'manual', note: 'no-agent' })}\n`;
    });
    await openFolderThen(page, '/en/automations/?guides=off&kind=documents');
    await expect(page.getByTestId('automation-r-consistency').getByTestId('automation-summary')).toHaveText('A source changed, so 1 page needs another look');
    // The Library ledger's own sentence for the same stored fact.
    await expect(page.getByTestId('round-ledger-pass-p-no-agent')).toContainText('Automations run in your own Claude Code, and it was not ready on this computer, so nothing was redrafted.');

    for (const width of [1280, 1040]) {
      await page.setViewportSize({ width, height: 800 });
      const rows = page.locator('[data-schedule-row]');
      await expect(rows).toHaveCount(2);
      const heights = await rows.evaluateAll((elements) => elements.map((el) => Math.round(el.getBoundingClientRect().height)));
      expect(new Set(heights).size, `${width}: one row height (${heights.join(', ')})`).toBe(1);
      const summaryLines = await page.getByTestId('automation-summary').evaluateAll((elements) => elements.map((el) =>
        Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight))));
      expect(summaryLines, `${width}: each summary is one line`).toEqual([1, 1]);
    }
  });

  test('the question stands under its row, takes focus, and Escape gives it back', async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 949 });
    await installDesktopBridge(page, { seedRounds: true });
    await page.goto('/en/');
    await page.getByTestId('first-run-open').click();
    await expect(page.getByTestId('app-nav-rail')).toBeVisible();
    await page.goto('/ko/automations/?guides=off&kind=documents');
    const row = page.locator('[data-schedule-row]').filter({ visible: true }).first();
    const menu = row.getByTestId('automations-row-menu');
    await expect(menu).toBeVisible({ timeout: 30_000 });
    const rowBox = await box(row);
    await menu.click();
    const rowMenu = page.getByRole('menu');
    // A click sent while the menu still opens makes the driver scroll the page under it.
    await waitForAnimationsDone(rowMenu);
    await rowMenu.getByTestId('automations-remove').click();
    const confirm = page.getByTestId('automations-confirm-remove').filter({ visible: true }).first();
    await expect(confirm).toBeVisible();
    const group = await box(page.getByTestId('automations-remove-confirm').filter({ visible: true }).first());
    /* The question belongs to the row it asks about: no divider or other row between them. */
    expect(group.y - (rowBox.y + rowBox.height), 'the confirm opened away from its row').toBeLessThanOrEqual(16);
    expect(group.y, 'the confirm covered its row').toBeGreaterThanOrEqual(rowBox.y + rowBox.height);
    expect((await box(row)).y, 'the row moved when the question opened').toBe(rowBox.y);
    await expect(page.getByRole('button', { name: '취소', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(menu).toBeFocused();
  });});

for (const locale of ["en", "ko"]) {
  test(`a schedule's row reads whole in the smallest window with larger text, in ${locale}`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_WINDOW);
    await setTextSize(page, "larger");
    await installMapCheckBridge(page, { schedules: [NIGHTLY] });
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/automations/`);
    const cadence = page.locator('[role="gridcell"][data-automation-col="cadence"]');
    await expect(cadence).toBeVisible({ timeout: 30_000 });
    const words = (await cadence.locator("span").allTextContents()).filter(Boolean);
    expect(words.length, "the cadence says when and what holds it").toBe(2);
    expect((await clippedText(page)).filter((line) => words.some((word) => line.endsWith(word)))).toEqual([]);
  });
}
