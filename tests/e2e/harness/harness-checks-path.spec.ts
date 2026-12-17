import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

/**
 * **Harness › Checks as the path one change takes** (`docs/specs/2026-12-14-harness-checks-path.md`).
 *
 * The fixture repository gains a pre-push hook and a pull-request workflow; what a row says and
 * reads lives in `ChecksPathView.test.tsx`, so this keeps real layout only. `CHECKS_PATH_SHOTS=<dir>` also captures
 * every stage, and a row's dialog, over this checkout's own hooks and workflows at 1440x900 and
 * 1040x720.
 */

const FIXTURE = path.join(import.meta.dirname, "fixtures/checks-path");
const ROOT = path.join(import.meta.dirname, "../../..");
const SHOTS = process.env.CHECKS_PATH_SHOTS;
const CHECKS_YML = ".github/workflows/checks.yml";

const SOURCE = {
  ".githooks/pre-push": readFileSync(path.join(FIXTURE, "pre-push"), "utf8"),
  [CHECKS_YML]: readFileSync(path.join(FIXTURE, "checks.yml"), "utf8"),
};

/** The gap a stage grid keeps between a row's cells (`CELL_GAP`, `gap-x-6`). */
const CELL_GAP_PX = 24;

/** This repository's Git hooks, workflows, check programs and scripts, as Checks reads them. */
function repositoryFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(path.join(ROOT, ".githooks"))) files[`.githooks/${name}`] = readFileSync(path.join(ROOT, ".githooks", name), "utf8");
  for (const name of readdirSync(path.join(ROOT, ".github/workflows")).filter((file) => /\.ya?ml$/.test(file))) {
    files[`.github/workflows/${name}`] = readFileSync(path.join(ROOT, ".github/workflows", name), "utf8");
  }
  files[".github/check-programs.yml"] = readFileSync(path.join(ROOT, ".github/check-programs.yml"), "utf8");
  files["package.json"] = readFileSync(path.join(ROOT, "package.json"), "utf8");
  return files;
}

async function openChecks(page: Page, sourceOverrides: Record<string, string>) {
  await installHarnessRuntime(page, { sourceOverrides });
  return sourceOverrides;
}

const section = (page: Page) => page.locator('[data-testid="harness-section"][data-harness-section="checks"]');
const stage = (page: Page, id: string) => page.locator(`[role=tab][data-checks-stage="${id}"]`);
const dialog = (page: Page) => page.getByTestId("checks-detail-dialog");
const inspector = (page: Page) => page.getByTestId("checks-inspector");

/** Selects a row with a click and checks the docked inspector shows it, with no dialog. */
async function select(page: Page, row: ReturnType<Page["locator"]>) {
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(inspector(page).getByTestId("checks-detail")).toHaveAttribute("data-checks-row-id", (await row.getAttribute("data-option-key"))!);
  await expect(dialog(page)).toHaveCount(0);
}

test.describe("harness checks path", () => {
  test.use({ colorScheme: "dark" });

  test("at 1040px the band's selection clears every wire and nothing on Checks scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await openChecks(page, SOURCE);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=checks");
    await expect(section(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("[data-checks-wire]"), "one wire per pair of neighbouring stages").toHaveCount(4);
    for (const id of ["edit", "commit", "push", "pullRequest", "merged"]) {
      await stage(page, id).click();
      await waitForAnimationsDone(page.locator("body"));
      const overlaps = await page.evaluate(() => {
        const band = document.querySelector('[data-testid="checks-path-band"]')!;
        const box = band.querySelector("[data-selection-indicator]")!.getBoundingClientRect();
        return [...band.querySelectorAll("[data-checks-wire]")]
          .map((wire) => wire.getBoundingClientRect())
          .filter((wire) => wire.bottom > box.top && wire.top < box.bottom).length;
      });
      expect(overlaps, `${id}: wires the selection box crosses`).toBe(0);
      const bandBottom = await page.evaluate(() => {
        const band = document.querySelector('[data-testid="checks-path-band"]')!;
        return band.getBoundingClientRect().bottom - band.querySelector("[data-selection-indicator]")!.getBoundingClientRect().bottom;
      });
      expect(bandBottom, `${id}: the selection box touches the band's border`).toBeGreaterThanOrEqual(8);
      const sideways = await page.evaluate(() =>
        [document.querySelector('[data-harness-section="checks"]')!, ...document.querySelectorAll('[data-harness-section="checks"] *')]
          // A truncated name clips on purpose; what may not happen is a box that scrolls or spills sideways.
          .filter((element) => ["auto", "scroll", "visible"].includes(getComputedStyle(element).overflowX) && !element.closest("[data-checks-stage-label]"))
          .filter((element) => element.scrollWidth > element.clientWidth + 1)
          .map((element) => `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").slice(0, 60)}`),
      );
      expect(sideways, `${id}: elements wider than their box`).toEqual([]);
      const scroller = await page.getByTestId("harness-scroll").evaluate((node) => node.scrollWidth - node.clientWidth);
      expect(scroller, `${id}: the page scrolls sideways`).toBeLessThanOrEqual(0);
    }
    await stage(page, "pullRequest").click();
    await select(page, section(page).locator("[role=tabpanel] [data-option-key]").first());
    const inspectorSideways = await inspector(page).evaluate((root) =>
      [root, ...root.querySelectorAll("*")].filter((element) => element.scrollWidth > element.clientWidth + 1 && ["auto", "scroll", "visible"].includes(getComputedStyle(element).overflowX))
        .map((element) => `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").slice(0, 60)} ${element.scrollWidth}/${element.clientWidth}`),
    );
    expect(inspectorSideways, "the inspector scrolls sideways").toEqual([]);
  });

  test("a row's name and what it runs keep a gap, and the band clips nothing, on every stage of this repository in both languages at 1200 and 1440", async ({ page }) => {
    await openChecks(page, repositoryFiles());
    await mountHarnessVault(page);
    for (const locale of ["ko", "en"]) {
      for (const [width, height] of [[1200, 760], [1440, 900]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/${locale}/architecture/?view=checks`);
        await expect(section(page)).toBeVisible({ timeout: 30_000 });
        for (const id of ["edit", "commit", "push", "pullRequest", "merged"]) {
          await stage(page, id).click();
          await expect(section(page).locator(`[data-checks-stage="${id}"][aria-selected="true"]`)).toHaveCount(1);
          const touching = await section(page).locator("[role=tabpanel] [data-option-key]").evaluateAll((rows, minGap) =>
            rows.flatMap((row) => {
              const cells = [...row.children].filter((cell) => cell.getBoundingClientRect().width > 0);
              return cells.slice(1).flatMap((cell, index) => {
                const before = cells[index]!.getBoundingClientRect();
                const gap = cell.getBoundingClientRect().left - before.right;
                return gap < minGap ? [`${row.getAttribute("data-option-key")}: ${Math.round(gap)}px`] : [];
              });
            }), CELL_GAP_PX);
          expect(touching, `${locale} ${width} ${id}: cells closer than ${CELL_GAP_PX}px`).toEqual([]);
          // The list pane scrolls; a child of it that clips its content must not shrink to the pane's height.
          const clipped = await page.getByTestId("checks-path-band").evaluate((band) => band.scrollHeight - band.clientHeight);
          expect(clipped, `${locale} ${width} ${id}: the band cuts its stages`).toBeLessThanOrEqual(0);
        }
      }
    }
  });

  test("captures every stage over this repository", async ({ page }) => {
    test.skip(!SHOTS, "captures only when CHECKS_PATH_SHOTS names a folder");
    await openChecks(page, repositoryFiles());
    await mountHarnessVault(page);
    for (const locale of ["ko", "en"]) {
      for (const [width, height] of [[1440, 900], [1040, 720]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/${locale}/architecture/?view=checks`);
        await expect(section(page)).toBeVisible({ timeout: 30_000 });
        for (const id of ["edit", "commit", "push", "pullRequest", "merged"]) {
          await stage(page, id).click();
          await waitForAnimationsDone(page.locator("body"));
          await page.screenshot({ path: `${SHOTS}/${locale}-${id}-${width}.png` });
        }
        await select(page, section(page).locator("[role=tabpanel] [data-option-key]").first());
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/${locale}-merged-detail-${width}.png` });
        await stage(page, "pullRequest").click();
        await select(page, section(page).locator('[role=tabpanel] [data-option-key][data-checks-row="job"]').first());
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/${locale}-pullRequest-detail-${width}.png` });
        await select(page, section(page).locator('[data-checks-group="partlyLocal"] [data-option-key]').first());
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/${locale}-partlyLocal-detail-${width}.png` });
      }
    }
  });
});
