import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { AXE_PATH } from "../axe-source-path";
import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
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

const RECORD_PATH = `${HARNESS_SOURCE_ROOT}/.git/atlas-push-times.tsv`;
const MANY_PUSHES = readFileSync(path.join(ROOT, "tests/fixtures/harness-push-times/many-pushes.tsv"), "utf8");
/** What `read_harness_scopes` answers for the push-times record, by state. */
const PUSH_TIMES = {
  read: { status: "read", path: RECORD_PATH, failure: null, text: MANY_PUSHES },
  folder: { status: "unreadable", path: RECORD_PATH, failure: "not-a-file", text: null },
};

/**
 * Answers `read_harness_scopes` with the push-times record in `window.__pushTimes`, so a test can
 * change what the next Read files again finds, as removing a file on disk would.
 */
async function servePushTimes(page: Page, first: (typeof PUSH_TIMES)[keyof typeof PUSH_TIMES]): Promise<void> {
  await page.addInitScript(
    ({ first, repository }) => {
      type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      const state = window as unknown as { __pushTimes: unknown; __TAURI_INTERNALS__: Internals };
      state.__pushTimes = first;
      const inner = state.__TAURI_INTERNALS__.invoke.bind(state.__TAURI_INTERNALS__);
      state.__TAURI_INTERNALS__.invoke = (command, args = {}) =>
        command === "read_harness_scopes"
          ? Promise.resolve({ platform: "macos", repository, files: [], inlineHooks: [], worktree: { linked: false, unusedLocalFile: null }, localFileGit: null, pushTimes: state.__pushTimes })
          : inner(command, args);
    },
    { first, repository: HARNESS_SOURCE_ROOT },
  );
}

/** Every command Read files again may send on Checks: each reads, none starts a process. */
const REREAD_COMMANDS = new Set([
  "vault_path_exists",
  "read_vault_binary_file",
  "read_harness_scopes",
  "list_harness_source_directory",
  "read_harness_source_text",
  "harness_source_path_exists",
]);

/** Runs axe over each of `selectors` on the page; returns each violation with the elements it names. */
async function axeViolations(page: Page, selectors: string[]): Promise<string[]> {
  await waitForAnimationsDone(page.locator("body"));
  for (const selector of selectors) await expect(page.locator(selector)).toHaveCount(1);
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async (selectors) => {
    type Run = { violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> };
    const axe = (window as unknown as { axe: { run: (context: unknown, options: unknown) => Promise<Run> } }).axe;
    const run = await axe.run({ include: selectors.map((selector) => [selector]) }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } });
    return run.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
  }, selectors);
}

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
const detail = (page: Page) => page.getByTestId("checks-detail");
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
  // The installed app's content security policy refuses the inline axe script the first test injects.
  test.use({ colorScheme: "dark", bypassCSP: true });

  test("draws the path, shows every row in the inspector and reads nothing new while Checks is drawn", async ({ page }) => {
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
    for (const index of [0, 1, 2]) await select(page, rows.nth(index));
    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth(1)).toBeFocused();
    await expect(detail(page)).toHaveAttribute("data-checks-row-id", (await rows.nth(1).getAttribute("data-option-key"))!);
    await rows.filter({ hasText: "Windows tests" }).click();
    await expect(detail(page)).toContainText("Windows에서 실행되고");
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
    await select(page, section(page).locator("[role=tabpanel] [data-option-key]").first());
    const inspectorSideways = await inspector(page).evaluate((root) =>
      [root, ...root.querySelectorAll("*")].filter((element) => element.scrollWidth > element.clientWidth + 1 && ["auto", "scroll", "visible"].includes(getComputedStyle(element).overflowX))
        .map((element) => `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").slice(0, 60)} ${element.scrollWidth}/${element.clientWidth}`),
    );
    expect(inspectorSideways, "the inspector scrolls sideways").toEqual([]);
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

  test("Push times reads its record once, opens Recent pushes and asks the app for nothing new (criteria 5 and 6)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChecks(page, SOURCE);
    await servePushTimes(page, PUSH_TIMES.read);
    await recordCommands(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=checks");
    await expect(section(page)).toBeVisible({ timeout: 30_000 });
    const group = section(page).locator('[data-checks-group="pushTimes"]');
    await expect(group.locator("[data-push-row]")).toHaveCount(8);
    const commands = () => page.evaluate(() => (window as unknown as { __commands: string[] }).__commands.slice());
    const own = (list: string[]) => list.filter((command) => !command.startsWith("plugin:event"));
    expect(own(await commands()).filter((command) => command === "read_harness_scopes"), "the record arrives with the agent settings, read once").toHaveLength(1);

    const before = (await commands()).length;
    const open = page.getByTestId("checks-push-recent-open");
    await open.focus();
    await page.keyboard.press("Enter");
    const recent = page.getByTestId("checks-recent-pushes-dialog");
    await expect(recent).toBeVisible();
    await expect(recent.locator("[data-recent-push]")).toHaveCount(10);
    expect(await axeViolations(page, ['[data-testid="checks-recent-pushes-dialog"]']), "Recent pushes").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(recent).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(await axeViolations(page, ['[data-harness-section="checks"]']), "Push with Push times").toEqual([]);
    // Drawing Push times, its dialog and the scale reads nothing and starts nothing: no process.
    expect(own((await commands()).slice(before)), "Push times asks the app for nothing while it is drawn").toEqual([]);

    // Read files again reads the record once more through the same command, and nothing else new.
    const reread = (await commands()).length;
    await page.getByTestId("harness-overview-retry").click();
    await expect(group.locator("[data-push-row]")).toHaveCount(8, { timeout: 30_000 });
    // Process-count probe: a process could start only through a native command, and every command
    // Read files again sends is a read; the record comes once more with the agent settings.
    const again = own((await commands()).slice(reread));
    expect(again.filter((command) => command === "read_harness_scopes")).toHaveLength(1);
    expect([...new Set(again)].filter((command) => !REREAD_COMMANDS.has(command)), "Read files again starts no process").toEqual([]);
  });

  test("a folder at the record's name says so with its path, and Read files again shows the pushes once it is gone (criterion 7)", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await openChecks(page, SOURCE);
    await servePushTimes(page, PUSH_TIMES.folder);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=checks");
    await expect(section(page)).toBeVisible({ timeout: 30_000 });
    const unreadable = page.getByTestId("checks-push-unreadable");
    await expect(unreadable).toContainText("atlas-push-times.tsv");
    await expect(unreadable).toContainText(RECORD_PATH);
    await expect(section(page).locator('[data-checks-group="pushTimes"] [data-push-row]')).toHaveCount(0);
    // The rest of Push stays.
    await expect(section(page).locator('[role=tabpanel] [data-option-key="hook:.githooks/pre-push"]')).toBeVisible();
    await expect(section(page).locator('[role=tabpanel] [data-checks-row="command"]').first()).toBeVisible();

    await page.evaluate((record) => {
      (window as unknown as { __pushTimes: unknown }).__pushTimes = record;
    }, PUSH_TIMES.read);
    await page.getByTestId("harness-overview-retry").click();
    await expect(section(page).locator('[data-checks-group="pushTimes"] [data-push-row]')).toHaveCount(8, { timeout: 30_000 });
    await expect(unreadable).toHaveCount(0);
    await expect(page.getByTestId("checks-push-last-header")).toContainText("feat/push-times");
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
