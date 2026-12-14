import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { AXE_PATH } from "../axe-source-path";
import { installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

/**
 * **Harness › Checks as the path one change takes** (`docs/specs/2026-12-14-harness-checks-path.md`).
 *
 * The fixture repository gains a pre-push hook and a pull-request workflow; criterion 7 breaks that
 * workflow's YAML, then fixes it and reads the files again. `CHECKS_PATH_SHOTS=<dir>` also captures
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

/** Serves `checks.yml` as broken YAML until `window.__checksFixed` is set. */
async function breakChecksYaml(page: Page): Promise<void> {
  await page.addInitScript((file: string) => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, args = {}) => {
      const fixed = (window as unknown as { __checksFixed?: boolean }).__checksFixed;
      if (!fixed && command === "read_harness_source_text" && String(args.relativePath).replace(/^\/+/, "") === file) {
        const text = "jobs: [unclosed\n";
        return Promise.resolve({ text, lastModified: 0, bytes: text.length });
      }
      return inner(command, args);
    };
  }, CHECKS_YML);
}

/** Records every native command the page invokes, so a probe can say what Checks asked for. */
async function recordCommands(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const log: string[] = [];
    (window as unknown as { __commands: string[] }).__commands = log;
    internals.invoke = (command, args = {}) => {
      log.push(command);
      return inner(command, args);
    };
  });
}

async function openChecks(page: Page, sourceOverrides: Record<string, string>) {
  await installHarnessRuntime(page, { sourceOverrides });
  return sourceOverrides;
}

const section = (page: Page) => page.locator('[data-testid="harness-section"][data-harness-section="checks"]');
const stage = (page: Page, id: string) => page.locator(`[role=tab][data-checks-stage="${id}"]`);
const detail = (page: Page) => page.getByTestId("checks-detail");
const dialog = (page: Page) => page.getByTestId("checks-detail-dialog");

/** Opens a row's detail with a click, checks the dialog holds it, then closes it with Escape. */
async function openAndClose(page: Page, row: ReturnType<Page["locator"]>) {
  await row.click();
  await expect(dialog(page)).toBeVisible();
  await expect(detail(page)).toHaveAttribute("data-checks-row-id", (await row.getAttribute("data-option-key"))!);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(row).toBeFocused();
}

test.describe("harness checks path", () => {
  // The installed app's content security policy refuses the inline axe script the first test injects.
  test.use({ colorScheme: "dark", bypassCSP: true });

  test("draws the path, opens every row and reads nothing new while Checks is drawn", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChecks(page, SOURCE);
    await recordCommands(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=checks");
    await expect(section(page)).toBeVisible({ timeout: 30_000 });
    await expect(stage(page, "push")).toHaveAttribute("aria-selected", "true");
    await expect(section(page).locator("[role=tabpanel] [data-option-key]").first()).toHaveAttribute("data-option-key", "hook:.githooks/pre-push");
    await expect(dialog(page)).toHaveCount(0);

    const before = await page.evaluate(() => (window as unknown as { __commands: string[] }).__commands.length);
    await stage(page, "push").press("ArrowRight");
    await expect(stage(page, "pullRequest")).toHaveAttribute("aria-selected", "true");
    const rows = section(page).locator("[role=tabpanel] [data-option-key]");
    await expect(rows).toHaveCount(3);
    for (const index of [0, 1, 2]) await openAndClose(page, rows.nth(index));
    await rows.filter({ hasText: "Windows tests" }).focus();
    await page.keyboard.press("Enter");
    await expect(detail(page)).toContainText("Windows에서 실행되고");
    await page.getByTestId("checks-detail-dialog").getByRole("button", { name: "닫기" }).click();
    await expect(dialog(page)).toHaveCount(0);
    const after = await page.evaluate(() => (window as unknown as { __commands: string[] }).__commands.slice());
    expect(after.slice(before).filter((command) => !command.startsWith("plugin:event")), "Checks asks the app for nothing while it is drawn").toEqual([]);

    await waitForAnimationsDone(page.locator("body"));
    await page.addScriptTag({ path: AXE_PATH });
    const violations = await page.evaluate(async () => {
      type Run = { violations: Array<{ id: string }> };
      const axe = (window as unknown as { axe: { run: (context: unknown, options: unknown) => Promise<Run> } }).axe;
      const run = await axe.run({ include: [['[data-harness-section="checks"]']] }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } });
      return run.violations.map((violation) => `${violation.id}: ${(violation as unknown as { nodes: Array<{ target: string[] }> }).nodes.map((node) => node.target.join(" ")).join(", ")}`);
    });
    expect(violations).toEqual([]);
  });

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
    await section(page).locator("[role=tabpanel] [data-option-key]").first().click();
    await expect(dialog(page)).toBeVisible();
    const dialogSideways = await dialog(page).evaluate((root) =>
      [root, ...root.querySelectorAll("*")].filter((element) => element.scrollWidth > element.clientWidth + 1 && ["auto", "scroll", "visible"].includes(getComputedStyle(element).overflowX))
        .map((element) => `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").slice(0, 60)} ${element.scrollWidth}/${element.clientWidth}`),
    );
    expect(dialogSideways, "the dialog scrolls sideways").toEqual([]);
  });

  test("an unreadable workflow says so in place, and Read files again restores its jobs (criterion 7)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChecks(page, SOURCE);
    await breakChecksYaml(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=checks");
    await expect(section(page)).toBeVisible({ timeout: 30_000 });
    await stage(page, "pullRequest").click();
    const broken = section(page).locator('[data-option-key][data-checks-row="workflow"]');
    await expect(broken).toContainText("checks.yml");
    await expect(broken).toContainText("YAML을 읽지 못했어요");

    await page.evaluate(() => {
      (window as unknown as { __checksFixed: boolean }).__checksFixed = true;
    });
    await page.getByTestId("harness-overview-retry").click();
    await stage(page, "pullRequest").click();
    await expect(section(page).locator('[data-option-key][data-checks-row="job"]')).toHaveCount(3, { timeout: 30_000 });
    await expect(section(page).locator('[data-option-key][data-checks-row="workflow"]')).toHaveCount(0);
  });

  test("captures every stage over this repository", async ({ page }) => {
    test.skip(!SHOTS, "captures only when CHECKS_PATH_SHOTS names a folder");
    const files: Record<string, string> = {};
    for (const name of readdirSync(path.join(ROOT, ".githooks"))) files[`.githooks/${name}`] = readFileSync(path.join(ROOT, ".githooks", name), "utf8");
    for (const name of readdirSync(path.join(ROOT, ".github/workflows")).filter((file) => /\.ya?ml$/.test(file))) {
      files[`.github/workflows/${name}`] = readFileSync(path.join(ROOT, ".github/workflows", name), "utf8");
    }
    files[".github/check-programs.yml"] = readFileSync(path.join(ROOT, ".github/check-programs.yml"), "utf8");
    files["package.json"] = readFileSync(path.join(ROOT, "package.json"), "utf8");
    await openChecks(page, files);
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
        await section(page).locator("[role=tabpanel] [data-option-key]").first().click();
        await expect(dialog(page)).toBeVisible();
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/${locale}-merged-dialog-${width}.png` });
        await page.keyboard.press("Escape");
        await stage(page, "pullRequest").click();
        await section(page).locator('[role=tabpanel] [data-option-key][data-checks-row="job"]').first().click();
        await expect(dialog(page)).toBeVisible();
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/${locale}-pullRequest-dialog-${width}.png` });
        await page.keyboard.press("Escape");
        await section(page).locator('[data-checks-group="partlyLocal"] [data-option-key]').first().click();
        await expect(dialog(page)).toBeVisible();
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/${locale}-partlyLocal-dialog-${width}.png` });
        await page.keyboard.press("Escape");
      }
    }
  });
});
